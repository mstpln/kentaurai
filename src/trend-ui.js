const trendCss = `
<style id="kentaurai-trend-build-a">
.trend-top-controls{display:grid;gap:14px;margin:18px 0 14px}
.trend-category-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));height:40px;background:#11110f;border:1px solid var(--line);border-radius:10px;overflow:hidden}
.trend-category-tabs .segment-btn{height:100%;min-width:0;border:0;border-right:1px solid var(--line);border-radius:0;background:#11110f;color:#938d84;padding:0 8px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600}
.trend-category-tabs .segment-btn:last-child{border-right:0}
.trend-category-tabs .segment-btn:hover{color:var(--text);background:#161512}
.trend-category-tabs .segment-btn.active{background:#b7ac9c;border-color:var(--line);color:#1a1713}
.trend-scope-line{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px;border-top:1px solid var(--line-soft);padding-top:10px}
.trend-scope-line .filter-block{min-width:0}
.trend-period-menu{display:flex;align-items:center;gap:8px;min-width:0;padding:6px 2px;color:var(--muted)}
.trend-period-eyebrow{font-size:9px;text-transform:uppercase;letter-spacing:.08em;font-weight:650;white-space:nowrap}
.trend-period-choice{position:relative;display:inline-flex;align-items:center;min-width:0}
.trend-period-select{appearance:none;-webkit-appearance:none;border:0;background:transparent;color:var(--accent-soft);font:inherit;font-size:13px;font-weight:650;line-height:1.2;padding:3px 18px 3px 0;cursor:pointer;max-width:130px}
.trend-period-select:focus-visible{outline:1px solid var(--accent);outline-offset:2px;border-radius:4px}
.trend-period-select option{background:#10100f;color:var(--text)}
.trend-period-chevron{position:absolute;right:1px;top:50%;transform:translateY(-55%);font-size:14px;color:var(--muted);pointer-events:none}
.trend-detail-trigger{border:0;background:transparent;color:var(--muted);padding:7px 2px;display:flex;align-items:center;gap:6px;cursor:pointer;flex:0 0 auto}
.trend-detail-trigger:hover,.trend-detail-trigger.active{color:var(--accent-soft)}
.trend-detail-trigger svg{width:22px;height:22px;display:block;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.trend-filter-count{font-size:10px;font-weight:700;color:var(--accent-soft);font-variant-numeric:tabular-nums}
.trend-detail-panel{display:grid;grid-template-columns:repeat(5,minmax(0,1fr)) auto;gap:10px;align-items:end;padding:13px 0 4px;border-top:1px solid var(--line-soft)}
.trend-detail-field{min-width:0}.trend-detail-field label{display:block;font-size:9px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);font-weight:650;margin:0 0 6px}
.trend-detail-field select{width:100%;min-height:40px;border:1px solid var(--line);background:#10100f;color:var(--text);border-radius:9px;padding:8px 28px 8px 9px;font-size:11px}
.trend-detail-field select.active{border-color:#6a5336;color:var(--accent-soft);background:#17130f}
.trend-reset{min-height:40px;border:0;background:transparent;color:var(--muted);padding:0 4px;font-size:11px;cursor:pointer}.trend-reset:hover{color:var(--text)}
.trend-panel{overflow:hidden}
.trend-panel-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;padding:16px 0 10px}
.trend-panel-head h2{font-size:18px;margin:0;font-weight:650}.trend-panel-title-row{display:flex;align-items:center;gap:6px}.trend-sort-wrap{position:relative;display:inline-flex}.trend-sort-trigger{width:25px;height:25px;border:0;background:transparent;color:var(--muted);display:inline-flex;align-items:center;justify-content:center;padding:0;border-radius:6px;cursor:pointer}.trend-sort-trigger:hover,.trend-sort-trigger.active{color:var(--accent-soft);background:#171510}.trend-sort-trigger svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.trend-sort-menu{position:absolute;left:0;top:30px;z-index:30;width:190px;padding:5px;border:1px solid var(--line);border-radius:9px;background:#11110f;box-shadow:0 12px 30px rgba(0,0,0,.35)}.trend-sort-option{width:100%;border:0;background:transparent;color:var(--muted);text-align:left;padding:9px 10px;border-radius:6px;font-size:11px;cursor:pointer}.trend-sort-option:hover{background:#171510;color:var(--text)}.trend-sort-option.active{color:var(--accent-soft);font-weight:650}.trend-panel-kicker{font-size:9px;text-transform:uppercase;letter-spacing:.09em;color:var(--muted);font-weight:650;margin-bottom:4px}.trend-panel-period{font-size:10px;color:var(--muted);white-space:nowrap}
.trend-results{border-top:1px solid var(--line)}
.trend-result-row{width:100%;border:0;border-bottom:1px solid var(--line);background:transparent;color:var(--text);display:grid;grid-template-columns:92px minmax(0,1fr);gap:15px;padding:16px 4px;text-align:left;cursor:pointer}
.trend-result-row:last-child{border-bottom:0}.trend-result-row:hover{background:#11110f}.trend-result-row:focus-visible{outline:1px solid var(--accent);outline-offset:-1px}
.trend-win-block{border-right:1px solid var(--line);display:flex;flex-direction:column;justify-content:center;align-items:center;min-width:0;padding:0 10px}.trend-win-value{font-size:23px;line-height:1;font-weight:700;color:var(--accent-soft);font-variant-numeric:tabular-nums;white-space:nowrap}
.trend-result-main{min-width:0}.trend-result-name{font-size:15px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.trend-result-core{font-size:10px;color:var(--muted);margin-top:3px;display:flex;gap:8px;flex-wrap:wrap}.trend-result-core span+span:before{content:'·';margin-right:8px;color:#5f5a53}
.trend-result-pills{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,.9fr) minmax(0,1.45fr);gap:7px;margin-top:11px}.trend-metric-pill{border:1px solid var(--line);background:#151412;border-radius:9px;padding:7px 8px;min-width:0}.trend-metric-pill span{display:block;font-size:8px;text-transform:uppercase;letter-spacing:.055em;color:var(--muted);white-space:nowrap}.trend-metric-pill strong{display:block;margin-top:2px;font-size:11px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}.trend-metric-pill:last-child strong{font-size:clamp(8px,2.4vw,10.5px);overflow:visible;text-overflow:clip;letter-spacing:-.02em}
.trend-loading,.trend-no-data{padding:34px 12px;text-align:center;color:var(--muted);border-top:1px solid var(--line);font-size:12px}.trend-no-data strong{display:block;color:var(--text);font-size:14px;margin-bottom:5px}
@media(max-width:900px){.trend-detail-panel{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:760px){.trend-detail-panel{grid-template-columns:1fr 1fr}.trend-reset{grid-column:1/-1;justify-self:start}.trend-panel-head{padding-top:12px}}
@media(max-width:430px){.trend-top-controls{gap:11px}.trend-scope-line{gap:8px}.trend-period-menu{gap:7px;padding:4px 2px}.trend-period-select{font-size:12px}.trend-result-row{grid-template-columns:88px minmax(0,1fr);gap:12px;padding:14px}.trend-win-value{font-size:20px}.trend-result-name{font-size:13px}.trend-result-core{font-size:9px;gap:5px}.trend-result-core span+span:before{margin-right:5px}.trend-result-pills{gap:5px;margin-top:9px}.trend-metric-pill{padding:6px 5px}.trend-metric-pill span{font-size:6.8px;letter-spacing:.025em}.trend-metric-pill strong{font-size:9px}.trend-metric-pill:last-child strong{font-size:8.5px}.trend-detail-panel{gap:8px}.trend-detail-field select{font-size:10px;padding-left:7px}.trend-panel-period{display:none}}
@media(max-width:340px){.trend-result-row{grid-template-columns:84px minmax(0,1fr);gap:10px;padding-left:12px;padding-right:12px}.trend-win-value{font-size:19px}.trend-result-pills{gap:4px}.trend-metric-pill{padding:6px 4px}.trend-metric-pill span{font-size:6.2px}.trend-metric-pill strong{font-size:8.5px}.trend-metric-pill:last-child strong{font-size:8px}}
</style>`;

const trendScript = `
<script id="kentaurai-trend-build-a-script">
(function(){
const TREND_CATEGORIES=[['trainers','Tränare'],['horses','Hästar'],['drivers','Kuskar']];
const TREND_PERIODS=[['2w','2 veckor'],['4w','4 veckor'],['3m','3 mån'],['6m','6 mån'],['1y','1 år']];
const TREND_SCOPES=[['all','All data'],['high_prize','Högre prissumma'],['weekday','Vardagstrav']];
const TREND_RACE_TYPES=[['all','Alla'],['sulky','Sulky'],['monte','Monté']];
const TREND_BREEDS=[['all','Alla'],['warmblood','Varmblod'],['coldblood','Kallblod']];
const TREND_METHODS=[['all','Alla'],['auto','Autostart'],['volt','Voltstart']];
const TREND_MIN_STARTS=[['all','Alla'],['3','Minst 3'],['5','Minst 5'],['10','Minst 10'],['20','Minst 20']];
const SLIDERS_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M14 4v6M4 17h2M10 17h10M10 14v6"/></svg>';
const TREND_SORT_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14M4 8l3-3 3 3"/><path d="M17 19V5M14 16l3 3 3-3"/></svg>';
state.trendRange=state.trendCategory==='horses'?'3m':'2w';
state.trendRaceScope=state.trendRaceScope||(state.trendCategory==='horses'?'high_prize':'all');
state.trendDetailFilters={trackId:'all',raceType:'all',breedType:'all',startMethod:'all',minStarts:state.trendCategory==='horses'?'3':'10',...(state.trendDetailFilters||{})};
state.trendFilterOpen=Boolean(state.trendFilterOpen);
state.trendFilterOptions=state.trendFilterOptions||null;
state.trendWinSort=state.trendWinSort||'win_rate_desc';
state.trendSortOpen=Boolean(state.trendSortOpen);
let trendRequestToken=0;
function trendLabel(options,value){return (options.find(x=>x[0]===value)||[])[1]||value}
function trendOptionHtml(options,active){return options.map(([value,label])=>'<option value="'+esc(value)+'" '+(String(value)===String(active)?'selected':'')+'>'+esc(label)+'</option>').join('')}
function trendSegment(options,active,attr){return '<div class="trend-category-tabs">'+options.map(([value,label])=>'<button type="button" class="segment-btn '+(value===active?'active':'')+'" '+attr+'="'+esc(value)+'">'+esc(label)+'</button>').join('')+'</div>'}
function detailCount(){const f=state.trendDetailFilters;return [f.trackId,f.raceType,f.breedType,f.startMethod,f.minStarts].filter(x=>x&&x!=='all').length}
function activeFilterCount(){return detailCount()+(state.trendRaceScope&&state.trendRaceScope!=='all'?1:0)}
function trackOptions(){const rows=(state.trendFilterOptions&&state.trendFilterOptions.tracks)||[];return [['all','Alla banor'],...rows.map(row=>[String(row.id),row.name])]}
function detailPanel(){if(!state.trendFilterOpen)return '';const f=state.trendDetailFilters;return '<div class="trend-detail-panel" id="trendDetailPanel"><div class="trend-detail-field"><label>Loppnivå</label><select id="trendRaceScopeSelect" class="'+(state.trendRaceScope!=='all'?'active':'')+'">'+trendOptionHtml(TREND_SCOPES,state.trendRaceScope)+'</select></div><div class="trend-detail-field"><label>Bana</label><select data-trend-detail="trackId" class="'+(f.trackId!=='all'?'active':'')+'">'+trendOptionHtml(trackOptions(),f.trackId)+'</select></div><div class="trend-detail-field"><label>Lopptyp</label><select data-trend-detail="raceType" class="'+(f.raceType!=='all'?'active':'')+'">'+trendOptionHtml(TREND_RACE_TYPES,f.raceType)+'</select></div><div class="trend-detail-field"><label>Rastyp</label><select data-trend-detail="breedType" class="'+(f.breedType!=='all'?'active':'')+'">'+trendOptionHtml(TREND_BREEDS,f.breedType)+'</select></div><div class="trend-detail-field"><label>Startmetod</label><select data-trend-detail="startMethod" class="'+(f.startMethod!=='all'?'active':'')+'">'+trendOptionHtml(TREND_METHODS,f.startMethod)+'</select></div><div class="trend-detail-field"><label>Minsta antal starter</label><select data-trend-detail="minStarts" class="'+(f.minStarts!=='all'?'active':'')+'">'+trendOptionHtml(TREND_MIN_STARTS,f.minStarts)+'</select></div><button type="button" class="trend-reset" id="trendReset">Återställ filter</button></div>'}
function trendPageControls(){const count=activeFilterCount();return '<div class="trend-top-controls"><div class="filter-block"><div class="filter-label">Kategori</div>'+trendSegment(TREND_CATEGORIES,state.trendCategory,'data-trend-category')+'</div><div class="trend-scope-line"><label class="trend-period-menu"><span class="trend-period-eyebrow">Tidsperiod</span><span class="trend-period-choice"><select class="trend-period-select" id="trendPeriodSelect" aria-label="Tidsperiod">'+trendOptionHtml(TREND_PERIODS,state.trendRange)+'</select><span class="trend-period-chevron" aria-hidden="true">⌄</span></span></label><button type="button" class="trend-detail-trigger '+(count?'active':'')+'" id="trendFilterToggle" aria-label="Detaljfilter" aria-expanded="'+(state.trendFilterOpen?'true':'false')+'">'+SLIDERS_ICON+(count?'<span class="trend-filter-count">'+count+'</span>':'')+'</button></div>'+detailPanel()+'</div>'}
function trendSortLabel(){return state.trendWinSort==='win_rate_asc'?'Lägst segerprocent':'Högst segerprocent'}
function trendSortControl(){if(state.trendCategory==='horses')return '';return '<span class="trend-sort-wrap"><button type="button" class="trend-sort-trigger '+(state.trendSortOpen?'active':'')+'" id="trendSortToggle" aria-label="Sortera segerprocent" aria-expanded="'+(state.trendSortOpen?'true':'false')+'">'+TREND_SORT_ICON+'</button>'+(state.trendSortOpen?'<span class="trend-sort-menu"><button type="button" class="trend-sort-option '+(state.trendWinSort==='win_rate_desc'?'active':'')+'" data-trend-sort="win_rate_desc">Högst segerprocent</button><button type="button" class="trend-sort-option '+(state.trendWinSort==='win_rate_asc'?'active':'')+'" data-trend-sort="win_rate_asc">Lägst segerprocent</button></span>':'')+'</span>'}
function trendPct(value){return value==null?'—':pct(value)}
function trendMoney(value){return value==null?'—':money(value)}
function metricPill(label,value){return '<span class="trend-metric-pill"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong></span>'}
function recentPlacings(item){const rows=(item.recentPlacings||[]).filter(v=>v!=null).map(v=>String(v));return rows.length?rows.join('–'):'—'}
function trendRows(items){if(!items.length)return '<div class="trend-no-data"><strong>Ingen statistik för valt urval</strong>Rankingen fylls automatiskt när verifierade resultat finns inom filtren.</div>';const horses=state.trendCategory==='horses';return '<div class="trend-results">'+items.map(item=>'<button type="button" class="trend-result-row" data-trend-id="'+esc(item.id)+'"><span class="trend-win-block">'+(horses?'<span class="trend-panel-kicker">Form</span><span class="trend-win-value">'+esc(item.formScore==null?'—':num(item.formScore))+'</span>':'<span class="trend-win-value">'+esc(trendPct(item.winRate))+'</span>')+'</span><span class="trend-result-main"><span class="trend-result-name">'+esc(item.name)+'</span><span class="trend-result-core">'+(horses?'<span>Senaste '+esc(recentPlacings(item))+'</span><span>Starter '+num(item.starts)+'</span><span>Vinster '+num(item.wins)+'</span>':'<span>Starter '+num(item.starts)+'</span><span>Vinster '+num(item.wins)+'</span><span>Förluster '+num(item.losses)+'</span>')+'</span><span class="trend-result-pills">'+(horses?metricPill('Seger %',trendPct(item.winRate))+metricPill('Topp 3%',trendPct(item.top3Rate))+metricPill('Prispengar',trendMoney(item.prizeSek)):metricPill('Topp 3%',trendPct(item.top3Rate))+metricPill('Galopp%',trendPct(item.gallopRate))+metricPill('Prispengar',trendMoney(item.prizeSek)))+'</span></span></button>').join('')+'</div>'}
async function renderTrendBuildA(){
  state.detail=null;state.gameDetail=null;state.gameSystemId=null;state.page='start';setNav('start');
  const token=++trendRequestToken;
  const f=state.trendDetailFilters;
  app.innerHTML='<div class="start-heading"><h1>Trend</h1><p>Rankning efter segerprocent och form.</p></div>'+trendPageControls()+'<section class="trend-panel"><div class="trend-panel-head"><div><div class="trend-panel-kicker">'+esc(trendLabel(TREND_CATEGORIES,state.trendCategory))+'</div><div class="trend-panel-title-row"><h2>'+(state.trendCategory==='horses'?'Starkast form':trendSortLabel())+'</h2>'+trendSortControl()+'</div></div><div class="trend-panel-period">'+esc(trendLabel(TREND_PERIODS,state.trendRange))+'</div></div><div id="trendResults" class="trend-loading">Läser statistik…</div></section>';
  bindTrendBuildA();
  try{
    const query=new URLSearchParams({category:state.trendCategory,period:state.trendRange,race_scope:state.trendRaceScope,race_type:f.raceType,breed_type:f.breedType,start_method:f.startMethod,min_starts:f.minStarts,sort:state.trendWinSort});
    if(f.trackId&&f.trackId!=='all')query.set('track_id',f.trackId);
    const data=await api('/trend?'+query.toString());
    if(token!==trendRequestToken||state.page!=='start')return;
    const target=document.getElementById('trendResults');if(!target)return;target.className='';target.innerHTML=trendRows(data.items||[]);bindTrendBuildA();
  }catch(err){
    if(token!==trendRequestToken||state.page!=='start')return;
    const target=document.getElementById('trendResults');if(target){target.className='trend-no-data';target.innerHTML='<strong>Kunde inte läsa Trend</strong>'+esc(err.message)}
  }
}
function bindTrendBuildA(){
  document.querySelectorAll('[data-trend-category]').forEach(button=>button.onclick=()=>{const next=button.dataset.trendCategory;if(next!==state.trendCategory){state.trendCategory=next;state.trendRange=next==='horses'?'3m':'2w';state.trendRaceScope=next==='horses'?'high_prize':'all';state.trendDetailFilters.minStarts=next==='horses'?'3':'10';state.trendSortOpen=false}renderTrendBuildA()});
  const period=document.getElementById('trendPeriodSelect');if(period)period.onchange=()=>{state.trendRange=period.value;renderTrendBuildA()};
  const scope=document.getElementById('trendRaceScopeSelect');if(scope)scope.onchange=()=>{state.trendRaceScope=scope.value;renderTrendBuildA()};
  const toggle=document.getElementById('trendFilterToggle');if(toggle)toggle.onclick=async()=>{state.trendFilterOpen=!state.trendFilterOpen;if(state.trendFilterOpen&&!state.trendFilterOptions)await loadTrendFilterOptions();renderTrendBuildA()};
  document.querySelectorAll('[data-trend-detail]').forEach(select=>select.onchange=()=>{state.trendDetailFilters[select.dataset.trendDetail]=select.value;renderTrendBuildA()});
  const reset=document.getElementById('trendReset');if(reset)reset.onclick=()=>{state.trendRaceScope=state.trendCategory==='horses'?'high_prize':'all';state.trendDetailFilters={trackId:'all',raceType:'all',breedType:'all',startMethod:'all',minStarts:state.trendCategory==='horses'?'3':'10'};renderTrendBuildA()};
  const sortToggle=document.getElementById('trendSortToggle');if(sortToggle)sortToggle.onclick=(event)=>{event.stopPropagation();state.trendSortOpen=!state.trendSortOpen;renderTrendBuildA()};
  document.querySelectorAll('[data-trend-sort]').forEach(button=>button.onclick=(event)=>{event.stopPropagation();state.trendWinSort=button.dataset.trendSort;state.trendSortOpen=false;renderTrendBuildA()});
  document.querySelectorAll('[data-trend-id]').forEach(button=>button.onclick=()=>openDetail(state.trendCategory,button.dataset.trendId));
}
async function loadTrendFilterOptions(){if(state.trendFilterOptions)return;try{state.trendFilterOptions=await api('/trend/filter-options')}catch{state.trendFilterOptions={tracks:[]}}}
const priorTrendRenderStart=renderStart;
renderStart=async function(){
  await priorTrendRenderStart();
  if(state.page!=='start')return;
  return renderTrendBuildA();
};
})();
</script>`;

export function enhanceTrendHtml(html) {
  return String(html)
    .replace('</head>', `${trendCss}</head>`)
    .replace('</body>', `${trendScript}</body>`);
}

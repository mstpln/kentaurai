export const phase1Css = `
<style id="kentaurai-phase1-style">
:root{--font-mono:var(--font-ui)}
 .bottom-inner{grid-template-columns:repeat(3,minmax(0,1fr))!important}
 .p1-spel-switcher{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));height:40px;gap:0;margin:0 0 22px;border-radius:10px;overflow:hidden}
 .p1-spel-switcher .p1-filter{height:100%;min-width:0;border:0;border-right:1px solid var(--line);border-radius:0;padding:0 5px;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;white-space:nowrap}
 .p1-spel-switcher .p1-filter:last-child{border-right:0}
 @media(max-width:430px){.p1-spel-switcher .p1-filter{font-size:11px;padding:0 2px}}
.p1-page{min-width:0}.p1-page-head{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;margin-bottom:16px}.p1-page-head h1{font-size:25px;line-height:1.18;margin:0;font-weight:650;letter-spacing:-.02em}.p1-page-head p{color:var(--muted);font-size:12px;margin:5px 0 0}.p1-kicker{font-size:9px;text-transform:uppercase;letter-spacing:.12em;color:var(--accent-soft);font-weight:650;margin-bottom:4px}
.p1-round-export{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:7px 11px;background:transparent;color:var(--muted);border:1px solid var(--line);border-radius:8px;font:inherit;font-size:12px;font-weight:600;white-space:nowrap;cursor:pointer;flex:none}.p1-round-export:hover:not(:disabled){background:rgba(127,127,127,.07);color:var(--text);border-color:var(--muted)}.p1-round-export:focus-visible{outline:2px solid var(--muted);outline-offset:2px}.p1-round-export:disabled{opacity:.55;cursor:wait}.p1-export-confirm{margin:auto;max-width:calc(100% - 32px);max-height:calc(100% - 32px);color:var(--text);box-sizing:border-box}.p1-export-confirm::backdrop{background:rgba(0,0,0,.72)}.p1-export-confirm-submit{background:rgba(127,127,127,.10);color:var(--text)}.p1-export-confirm-submit:hover:not(:disabled){background:rgba(127,127,127,.16)}.p1-round-export-status:empty{display:none}.p1-round-export-status{margin:0 0 12px;color:var(--muted);font-size:12px;line-height:1.45}
.p1-button,.p1-select,.p1-input,.p1-textarea{font:inherit;color:var(--text);background:#11110f;border:1px solid var(--line);border-radius:9px}.p1-button{min-height:38px;padding:8px 12px;cursor:pointer;font-size:12px;font-weight:600;transition:background .14s,border-color .14s,color .14s}.p1-button:hover{border-color:#62513a;color:var(--accent-soft)}.p1-button.primary{background:#241e16;border-color:#705634;color:var(--accent-soft)}.p1-button.danger{color:#d2a097}.p1-button:disabled{opacity:.45;cursor:not-allowed}.p1-control{min-height:40px;padding:8px 10px;width:100%;font-size:12px}.p1-input,.p1-select{min-height:40px;padding:8px 10px;width:100%;font-size:12px}.p1-textarea{width:100%;min-height:92px;padding:10px;resize:vertical;font-size:13px;line-height:1.45}.p1-label{display:block;color:var(--muted);font-size:10px;letter-spacing:.04em;margin:0 0 6px}.p1-row{display:flex;align-items:center;gap:9px}.p1-row.wrap{flex-wrap:wrap}.p1-card{background:var(--panel);border:1px solid var(--line);border-radius:11px;min-width:0;overflow:hidden}.p1-card-pad{padding:13px}.p1-muted{color:var(--muted)}.p1-small{font-size:10px;color:var(--muted)}.p1-chip{border:1px solid var(--line);background:#11110f;color:#bcb4a8;border-radius:7px;padding:4px 7px;font-size:9px;white-space:nowrap}.p1-chip.demo{border-color:#655033;color:var(--accent-soft);background:#1b1711}.p1-section{margin-top:17px}.p1-section-title{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 9px}.p1-section-title h2{font-size:15px;font-weight:600;margin:0}.p1-section-title span{font-size:10px;color:var(--muted)}
.p1-notice{padding:11px 12px;border:1px solid #514735;border-radius:9px;background:#191610;color:#c8beb0;font-size:11px;line-height:1.5}.p1-error{border-color:#66433e;background:#1e1513;color:#d9aaa0}.p1-empty{padding:22px 14px;text-align:center;color:var(--muted);font-size:12px}.p1-empty strong{display:block;color:var(--text);font-weight:600;margin-bottom:4px}.p1-loading-line{height:64px;border-radius:10px;background:linear-gradient(90deg,#141412,#1b1a17,#141412);background-size:200% 100%;animation:p1-pulse 1.2s ease-in-out infinite}@keyframes p1-pulse{to{background-position:-200% 0}}
.search-results .search-item{width:100%;border:0;background:transparent;color:var(--text);font:inherit;cursor:pointer}.search-results .search-item:hover{background:#1d1c19}
.p1-settings-list{display:grid;gap:7px}.p1-settings-row,.p1-run-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:10px;padding:11px 12px;border:1px solid var(--line);border-radius:9px;background:var(--surface)}.p1-settings-row strong,.p1-run-row strong{display:block;font-size:12px;font-weight:650}.p1-settings-row small,.p1-run-row small{display:block;margin-top:3px;color:var(--muted);font-size:10px}.p1-settings-row time,.p1-run-row time{color:var(--muted);font:10px var(--font-mono);white-space:nowrap}.p1-settings-state{padding:4px 7px;border:1px solid #41513c;border-radius:999px;color:#bac8a7;font-size:10px;white-space:nowrap}.p1-settings-state.error{border-color:#66433e;color:#d9aaa0}.p1-run-row{grid-template-columns:minmax(0,1fr) auto auto auto;border:0;border-radius:0;border-bottom:1px solid var(--line-soft);background:transparent}.p1-run-row:last-child{border-bottom:0}
.p1-filterbar{display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin-bottom:12px}.p1-filter{background:#11110f;border:1px solid var(--line);color:var(--muted);border-radius:8px;padding:7px 11px;min-height:36px;cursor:pointer;font-size:11px}.p1-filter.active{background:#241e16;border-color:#705634;color:var(--accent-soft)}
.p1-round-list{display:grid;gap:9px}.p1-round{width:100%;padding:13px 15px;text-align:left;color:var(--text);cursor:pointer;transition:border-color .14s,background .14s}.p1-round:hover{border-color:#564632;background:#171511}.p1-round-top{display:flex;align-items:center;gap:9px}.p1-round-head-title{display:inline-flex;align-items:center;gap:9px;flex-wrap:wrap}.p1-round-head-title .p1-game{font-size:13px;line-height:1;padding:5px 9px;border-radius:7px}.p1-game{font-size:10px;font-weight:700;letter-spacing:.05em;color:var(--accent-soft);border:1px solid #5b4a31;background:#1b1712;border-radius:6px;padding:4px 6px}.p1-game.v86{border-color:#3a3d43;background:#15171a;color:#aab2bc}.p1-game.gs75{border-color:#15614E;background:#0d2a22;color:#7ce0be}.p1-round-name{font-size:15px;font-weight:650}.p1-round-meta{font-size:11px;color:var(--muted);margin-top:7px}.p1-round-facts{margin-left:auto;display:flex;gap:14px;color:var(--muted);font-size:10px;text-align:right}.p1-synthetic-banner{margin:0 0 10px;font-size:10px;color:var(--accent-soft)}
.p1-legs{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px;margin:0 0 13px}.p1-legs[data-leg-count="7"]{grid-template-columns:repeat(7,minmax(0,1fr))}.p1-leg-tab{border:1px solid var(--line);background:#11110f;color:var(--muted);border-radius:8px;padding:8px 5px;text-align:left;min-width:0;cursor:pointer}.p1-leg-tab.active{border-color:#705634;background:#241e16;color:var(--text)}.p1-leg-tab strong{font-size:11px;display:block}.p1-leg-tab span{font-size:9px;display:block;color:var(--muted);margin-top:3px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.p1-leg-tab .p1-leg-track{font-size:10px;font-weight:600;color:var(--text);margin-top:2px}.p1-leg-tab.active span{color:var(--accent-soft)}.p1-leg-pick{font-size:9px;font-weight:700;margin-top:2px;color:var(--accent-soft)}
.p1-leg-head{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;margin:0 0 8px}.p1-leg-head h2{font-size:15px;margin:0}.p1-leg-head p{font-size:10px;color:var(--muted);margin:4px 0 0}
.p1-horses{display:grid;gap:7px}.p1-horse{background:#11110f;border:1px solid var(--line);border-radius:10px;overflow:hidden}.p1-horse-grid{display:grid;grid-template-columns:26px minmax(130px,1.6fr) repeat(4,minmax(58px,.75fr)) 30px;align-items:center;gap:8px;padding:9px 10px;min-width:0}.p1-horse-num{color:var(--accent-soft);font-weight:700;font-size:12px}.p1-horse-ident{min-width:0}.p1-horse-name{font-size:12px;font-weight:650;overflow-wrap:anywhere}.p1-horse-driver{font-size:10px;color:var(--muted);margin-top:1px;overflow-wrap:anywhere}.p1-form{font-size:10px;color:#bdb6ac;margin-top:4px;line-height:1.35;overflow-wrap:anywhere}.p1-result{white-space:nowrap}.p1-result-win{color:#9db09a}.p1-result-dq{color:#c78d81}.p1-gallop{color:#d2924d}.p1-horse-metric{min-width:0}.p1-horse-metric small{display:block;color:var(--muted);font-size:8px;text-transform:uppercase;letter-spacing:.03em;white-space:nowrap}.p1-horse-metric strong{display:block;font-size:11px;margin-top:3px;font-weight:650;white-space:nowrap;font-variant-numeric:tabular-nums}.p1-market{color:var(--accent-soft)}.p1-expand-btn{width:30px;height:34px;border:1px solid var(--line);border-radius:8px;background:#151412;color:#a59d91;cursor:pointer}.p1-note-dot{color:var(--accent-soft);font-size:9px;margin-left:5px}.p1-horse-expanded{border-top:1px solid var(--line-soft);padding:11px;background:#0e0e0d}.p1-stat-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}.p1-stat-card{min-width:0;padding:10px;border:1px solid var(--line-soft);border-radius:9px;background:#141412}.p1-stat-label{font-size:9px;color:var(--muted);line-height:1.25}.p1-stat-value{font-size:15px;font-weight:650;margin-top:4px;font-variant-numeric:tabular-nums;white-space:nowrap}.p1-stat-note{font-size:9px;color:var(--muted);margin-top:2px;overflow-wrap:anywhere}.p1-stat-pair{display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:5px}.p1-stat-pair strong{display:block;font-size:11px;white-space:nowrap}.p1-stat-pair span{font-size:8px;color:var(--muted)}.p1-history-table{width:100%;border-collapse:collapse;font-size:10px}.p1-history-table th{text-align:left;color:var(--muted);font-size:8px;font-weight:600;text-transform:uppercase;letter-spacing:.04em;padding:7px 7px;border-bottom:1px solid var(--line)}.p1-history-table td{padding:7px;border-bottom:1px solid var(--line-soft);vertical-align:top}.p1-history-table tr:last-child td{border-bottom:0}.p1-history-driver{overflow-wrap:anywhere;max-width:170px}.p1-mobile-history{display:none}
.p1-notes-list{display:grid;gap:7px}.p1-note-card{padding:10px 11px;border:1px solid var(--line-soft);border-radius:9px;background:#131311}.p1-note-meta{font-size:10px;color:var(--accent-soft);margin-bottom:5px}.p1-note-text{font-size:12px;line-height:1.45;white-space:pre-wrap;overflow-wrap:anywhere}.p1-note-actions{display:flex;gap:6px;margin-top:8px}.p1-note-actions .p1-button{min-height:32px;padding:5px 9px;font-size:10px}.p1-editor{display:grid;gap:9px;margin-top:10px;padding:11px;border:1px solid var(--line);border-radius:10px;background:#11110f}.p1-preview{padding:8px 9px;border-radius:8px;border:1px solid var(--line-soft);font-size:10px;color:#c7c0b6;line-height:1.45}
.p1-builder-selects{display:grid;grid-template-columns:minmax(130px,.55fr) minmax(0,1.45fr) minmax(120px,.7fr);gap:10px;margin-bottom:12px}.p1-builder-legs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.p1-builder-leg{padding:10px 11px}.p1-builder-leg-head{display:flex;align-items:center;gap:7px;margin-bottom:8px}.p1-builder-leg-head strong{font-size:12px}.p1-builder-leg-head span{font-size:10px;color:var(--muted)}.p1-spike{margin-left:auto;color:var(--accent-soft);font-size:8px;font-weight:700;letter-spacing:.08em}.p1-number-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px}.p1-number{min-height:37px;border:1px solid var(--line);border-radius:8px;background:#10100f;color:#aaa39a;font-size:12px;font-variant-numeric:tabular-nums;cursor:pointer}.p1-number.selected{background:#302516;border-color:#9b7440;color:#e1c28c}.p1-summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:10px;overflow:hidden}.p1-summary-item{background:var(--panel);padding:10px}.p1-summary-item small{font-size:9px;color:var(--muted);display:block}.p1-summary-item strong{font-size:14px;display:block;margin-top:3px;font-variant-numeric:tabular-nums}.p1-save-row{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:8px;align-items:end;margin-top:10px}
.p1-finance{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:0 0 17px}.p1-finance-card{padding:13px}.p1-finance-card small{display:block;font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}.p1-finance-card strong{display:block;font-size:19px;margin-top:5px;font-variant-numeric:tabular-nums}.p1-positive{color:#9db09a}.p1-negative{color:#c78d81}.p1-neutral{color:#d2c9bb}.p1-rounds{display:grid;gap:8px}.p1-saved-round{overflow:hidden}.p1-saved-round-head{width:100%;border:0;background:transparent;color:var(--text);padding:12px 13px;text-align:left;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;cursor:pointer}.p1-saved-round-head:hover{background:#171612}.p1-saved-round-title{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;font-weight:600}.p1-saved-round-meta{font-size:10px;color:var(--muted);margin-top:4px}.p1-saved-round-result{text-align:right;font-size:11px;white-space:nowrap}.p1-systems{border-top:1px solid var(--line-soft);padding:0 10px 9px;display:grid;gap:6px}.p1-system{border:1px solid var(--line-soft);border-radius:8px;overflow:hidden}.p1-system-head{width:100%;background:#11110f;border:0;color:var(--text);padding:9px 10px;text-align:left;display:flex;justify-content:space-between;gap:8px;cursor:pointer}.p1-system-head strong{font-size:11px}.p1-system-head span{font-size:10px;color:var(--muted)}.p1-system-detail{padding:10px;border-top:1px solid var(--line-soft)}.p1-detail-figures{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-bottom:9px}.p1-detail-figure{border:1px solid var(--line-soft);border-radius:7px;padding:7px}.p1-detail-figure small{display:block;font-size:8px;color:var(--muted)}.p1-detail-figure strong{font-size:11px}.p1-result-legs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}.p1-result-leg{border:1px solid var(--line-soft);border-radius:7px;padding:7px;font-size:9px;min-width:0}.p1-result-leg strong{display:block;color:var(--muted);font-size:8px;margin-bottom:4px}.p1-result-winner{color:#9db09a;border-color:#465545}.p1-result-missed{color:#c78d81;border-color:#5b3b36}.p1-result-pending{color:#b9b1a5}.p1-picks{overflow-wrap:anywhere;line-height:1.4}.p1-performance{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.p1-performance .p1-card{padding:11px}.p1-performance small{display:block;color:var(--muted);font-size:9px}.p1-performance strong{display:block;font-size:16px;margin-top:4px}.p1-modal-backdrop{position:fixed;z-index:100;inset:0;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:16px}.p1-modal{width:min(390px,100%);padding:15px;background:var(--panel);border:1px solid var(--line);border-radius:12px}.p1-modal h2{font-size:15px;margin:0 0 6px}.p1-modal p{font-size:12px;color:var(--muted);margin:0 0 14px}.p1-modal-actions{display:flex;justify-content:flex-end;gap:7px}.p1-focus:focus-visible,.p1-button:focus-visible,.p1-number:focus-visible,.p1-select:focus-visible,.p1-input:focus-visible,.p1-textarea:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
@media(max-width:820px){.p1-legs{grid-template-columns:repeat(4,minmax(0,1fr))}.p1-horse-grid{grid-template-columns:23px minmax(115px,1.4fr) repeat(4,minmax(50px,.7fr)) 29px;gap:6px}.p1-stat-grid{grid-template-columns:repeat(4,minmax(0,1fr))}.p1-builder-legs{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:620px){.p1-page-head{align-items:flex-start}.p1-page-head h1{font-size:22px}.p1-round{padding:11px}.p1-round-facts{display:none}.p1-legs{grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}.p1-horse-grid{grid-template-columns:22px minmax(0,1fr) 42px 48px 48px 42px 28px;gap:4px;padding:8px 6px}.p1-horse-name{font-size:11px}.p1-horse-driver{font-size:9px}.p1-form{font-size:9px}.p1-horse-metric small{font-size:7px;letter-spacing:0}.p1-horse-metric strong{font-size:10px}.p1-expand-btn{width:27px}.p1-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.p1-stat-card{padding:8px}.p1-stat-value{font-size:14px}.p1-history-table-wrap{display:none}.p1-mobile-history{display:grid}.p1-history-item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 8px;padding:8px 1px;border-bottom:1px solid var(--line-soft);font-size:10px}.p1-history-item:last-child{border-bottom:0}.p1-history-main{font-weight:600;min-width:0;overflow-wrap:anywhere}.p1-history-result{text-align:right;white-space:nowrap;font-weight:650}.p1-history-sub{grid-column:1/-1;color:var(--muted);overflow-wrap:anywhere}.p1-builder-selects{grid-template-columns:1fr 1.5fr}.p1-builder-selects .p1-name-field{grid-column:1/-1;grid-row:2}.p1-builder-legs{grid-template-columns:1fr}.p1-number{min-height:40px}.p1-summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.p1-finance{grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.p1-finance-card{padding:10px}.p1-finance-card:nth-child(3){grid-column:1/-1}.p1-finance-card strong{font-size:17px}.p1-result-legs{grid-template-columns:repeat(2,minmax(0,1fr))}.p1-detail-figures{grid-template-columns:repeat(2,minmax(0,1fr))}.p1-performance{grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}.p1-performance .p1-card{padding:9px}.p1-performance strong{font-size:14px}.p1-save-row{grid-template-columns:1fr 1fr}.p1-save-row input{grid-column:1/-1}.p1-save-row .p1-button{width:100%}}
@media(max-width:620px){.p1-settings-row,.p1-run-row{grid-template-columns:minmax(0,1fr) auto;gap:7px}.p1-settings-row time,.p1-run-row time{grid-column:1/-1}.p1-run-row small{grid-column:1/-1}}
@media(max-width:360px){.p1-horse-grid{grid-template-columns:20px minmax(0,1fr) 38px 43px 43px 37px 26px;gap:3px;padding:7px 5px}.p1-horse-metric small{font-size:6.5px}.p1-horse-metric strong{font-size:9px}.p1-horse-name{font-size:10px}.p1-form{font-size:8px}.p1-stat-label{font-size:8px}.p1-stat-pair{gap:2px}.p1-stat-pair strong{font-size:10px}}
@media(min-width:621px){.p1-builder-legs{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(prefers-reduced-motion:reduce){.p1-loading-line{animation:none}.p1-button,.p1-round{transition:none}}
#p1-global-storage-status{max-width:1120px;margin:12px auto}
.p1-systems[hidden],.p1-system-detail[hidden],.p1-expanded-host[hidden],.p1-note-dot[hidden]{display:none!important}
@media(min-width:768px){.p1-stat-grid{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(max-width:767px){
 .p1-finance{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
 .p1-finance-card{min-width:0;padding:10px 8px}
 .p1-finance-card:nth-child(3){grid-column:auto}
 .p1-finance-card small{font-size:9px;letter-spacing:.03em}
 .p1-finance-card strong{font-size:clamp(12px,3.4vw,17px);overflow-wrap:anywhere}
 .p1-horse-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;padding:10px}
 .p1-horse-num{grid-column:1;grid-row:1;align-self:start;justify-self:start}
 .p1-horse-ident{grid-column:1/-1;grid-row:1;padding-left:30px;padding-right:40px;min-width:0}
 .p1-expand-btn{grid-column:4;grid-row:1;justify-self:end;align-self:start;width:40px;min-height:44px}
 .p1-horse-name{font-size:13px;overflow-wrap:anywhere}
 .p1-horse-driver,.p1-form{font-size:11px}
 .p1-horse-metric{grid-row:2;min-width:0;text-align:left}
 .p1-horse-metric small{font-size:10px;white-space:normal}
 .p1-horse-metric strong{font-size:13px}
 .p1-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr))}
 .p1-stat-label{font-size:10px}.p1-stat-pair strong{font-size:13px}
 .p1-history-item{font-size:11px}
}

/* Upcoming starter cards: keep factual identifiers together above a separated KPI row. */
.p1-horse-grid{display:block;padding:0}
.p1-horse-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0;padding:10px 12px}
.p1-horse-body{padding:10px 12px}
.p1-horse-select{display:flex;align-items:flex-start;gap:7px;min-width:0;flex:1;flex-wrap:nowrap;background:transparent;border:0;padding:0;margin:0;color:inherit;font:inherit;text-align:left;cursor:pointer}
.p1-horse-select:disabled{cursor:default}
.p1-horse-title-stack{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.p1-horse-name-row{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap;min-width:0}
.p1-horse-main{display:flex;align-items:baseline;gap:6px;min-width:0;flex:1;flex-wrap:wrap}
.p1-horse-main .p1-horse-num,.p1-horse-select .p1-horse-num{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 5px;border-radius:6px;font-size:13px;line-height:1;flex:none;transition:background .12s,color .12s}
.p1-horse-main .p1-horse-name,.p1-horse-select .p1-horse-name{font-size:14px;line-height:18px;overflow-wrap:anywhere;min-width:0;max-width:100%}
.p1-horse-meta{display:block;font-size:10px;line-height:1.25;color:var(--muted);white-space:nowrap;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.p1-horse-top-right{display:flex;align-items:flex-start;gap:10px;flex:none}
.p1-horse-headline-metrics{display:flex;align-items:center;gap:12px;flex:none}
.p1-horse-headline-metric{text-align:right;min-width:44px}
.p1-horse-headline-metric small{display:block;font-size:8px;line-height:1.1;letter-spacing:.03em;text-transform:uppercase;color:var(--muted);white-space:nowrap}
.p1-horse-headline-metric strong{display:block;font-size:13px;line-height:1.25;margin-top:1px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.p1-horse-top .p1-expand-btn{flex:none;width:27px;height:27px;min-height:27px;align-self:flex-start}
.p1-horse-info{display:flex;align-items:center;flex-wrap:wrap;gap:3px 8px;margin-top:3px;font-size:10px;line-height:15px;color:#bdb6ac}
.p1-horse-years{font-variant-numeric:tabular-nums}
.p1-info-unit{white-space:normal;min-width:0;max-width:100%;overflow-wrap:anywhere}
.p1-horse-info .p1-info-unit + .p1-info-unit::before{content:'·';margin-right:8px;color:#9AA2BA;font-weight:700}
.p1-info-label{color:var(--muted)}
.p1-info-value{color:var(--text);font-weight:500}
.p1-money-conflict{display:inline-block;max-width:100%;white-space:normal;overflow-wrap:anywhere;font-weight:600}
.p1-horse-info .p1-form{font-size:inherit;margin:0;line-height:inherit;overflow-wrap:normal}
.p1-shoes{display:inline-flex;align-items:center;gap:2px;vertical-align:middle}
.p1-shoe-symbol{display:inline-flex;vertical-align:middle;color:#bdb6ac}
.p1-shoe-symbol svg{display:block}
.p1-equipment-changed{color:#e15c64;font-weight:600}
.p1-handicap-badge{display:inline-block;background:#302414;border:1px solid #a37b3a;color:#f3c77a;border-radius:4px;padding:0 5px;font-size:10px;line-height:17px;font-weight:700;white-space:nowrap}
.p1-scratched-label{display:inline-flex;align-items:center;border:1px solid #d95f66;background:#4c2126;color:#ffe4e4;padding:1px 7px;border-radius:4px;font-size:10px;line-height:16px;letter-spacing:.03em;font-weight:800;white-space:nowrap;align-self:baseline}
.p1-horse-selected{border-color:#705634;background:#1b1813}
.p1-horse-selected .p1-horse-num{background:#705634;color:#fff}
.p1-horse-scratched{background:#191211;border-color:#a64a51;border-left:3px solid #dc666e}
.p1-horse-scratched .p1-horse-name{text-decoration:line-through;color:#b5a3a2}
.p1-horse-scratched .p1-horse-info,.p1-horse-scratched .p1-horse-stats,.p1-horse-scratched .p1-horse-headline-metrics{opacity:.52}
.p1-horse-separator{height:1px;background:var(--line);margin:10px 0}
.p1-horse-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:0;align-items:stretch}
.p1-horse-stats .p1-horse-metric{grid-row:auto;text-align:center;min-width:0;padding:0 8px;border-left:1px solid var(--line)}
.p1-horse-stats .p1-horse-metric:first-child{border-left:0}
.p1-horse-stats .p1-horse-metric small{font-size:8px;letter-spacing:.02em;white-space:nowrap}
.p1-horse-stats .p1-horse-metric strong{font-size:12px;margin-top:3px}
.p1-horse-metric-sub{margin-top:2px;font-size:10px;line-height:1.25;white-space:normal;overflow-wrap:anywhere}
.p1-horse-metric-sub .p1-result{white-space:nowrap}
.p1-horse-stats .p1-horse-metric strong{white-space:normal;overflow-wrap:anywhere}
.p1-coupon-bar{margin:0 0 13px;padding:11px 12px}
.p1-coupon-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.p1-coupon-title{display:flex;align-items:center;gap:8px;min-width:0}
.p1-coupon-title strong{font-size:13px;font-weight:650}
.p1-coupon-figures{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.p1-coupon-fig small{display:block;font-size:8px;text-transform:uppercase;letter-spacing:.03em;color:var(--muted)}
.p1-coupon-fig strong{display:block;font-size:13px;font-weight:700;font-variant-numeric:tabular-nums;margin-top:1px}
.p1-coupon-actions{display:flex;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap}
.p1-coupon-actions .p1-input{flex:1;min-width:160px;min-height:36px;padding:6px 10px}
.p1-coupon-actions .p1-button{min-height:36px;padding:6px 12px}
.p1-coupon-msg{margin-top:8px;font-size:11px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
@media(max-width:767px){
 .p1-legs[data-leg-count="7"]{grid-template-columns:repeat(4,minmax(0,1fr))}
 .p1-horse-grid{display:block;padding:0}
 .p1-horse-top{display:flex;gap:6px;padding:9px 11px}
 .p1-horse-body{padding:10px 11px}
 .p1-horse-main,.p1-horse-select{padding:0;grid-column:auto;grid-row:auto}
 .p1-horse-main .p1-horse-name,.p1-horse-select .p1-horse-name{font-size:13px}
 .p1-horse-main .p1-horse-num,.p1-horse-select .p1-horse-num{font-size:12px;min-width:20px;height:20px}
 .p1-horse-top-right{gap:6px}
 .p1-horse-headline-metrics{gap:8px}
 .p1-horse-headline-metric{min-width:38px}
 .p1-horse-headline-metric strong{font-size:12px}
 .p1-horse-meta{font-size:10px}
 .p1-horse-info{font-size:10px}
 .p1-horse-top .p1-expand-btn{width:27px;height:27px;min-height:27px}
 .p1-horse-stats{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:0;align-items:stretch}
 .p1-horse-stats .p1-horse-metric{padding:0 4px}
 .p1-horse-stats .p1-horse-metric small{font-size:7.5px;white-space:normal}
 .p1-horse-stats .p1-horse-metric strong{font-size:11px}
 .p1-horse-metric-sub{font-size:9px}
 .p1-coupon-actions{display:grid;grid-template-columns:1fr 1fr}
 .p1-coupon-actions .p1-input{grid-column:1/-1;min-width:0}
 .p1-coupon-actions .p1-button{width:100%}
}
@media(max-width:360px){
 .p1-horse-grid{padding:0}
 .p1-horse-top{padding:8px 8px}
 .p1-horse-body{padding:9px 8px}
 .p1-horse-headline-metrics{gap:6px}
 .p1-horse-headline-metric strong{font-size:11px}
 .p1-horse-info{font-size:9px;gap:3px 6px}
 .p1-horse-stats .p1-horse-metric{padding:0 2px}
 .p1-horse-stats .p1-horse-metric small{font-size:6.5px}
 .p1-horse-stats .p1-horse-metric strong{font-size:10px}
}
</style>`;

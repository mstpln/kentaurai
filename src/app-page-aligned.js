import {
  renderAppPage as renderLocalizedAppPage,
  renderLoginPage,
  htmlResponse,
  redirectResponse,
  safeReturnPath
} from './app-page-localization.js';
import { RACE_TYPE_OPTIONS, STL_CLASS_OPTIONS } from './race-classification.js';

export { renderLoginPage, htmlResponse, redirectResponse, safeReturnPath };

export function formatTrackAddress(detail) {
  const street = String(detail?.address?.street || '').trim();
  const postal = String(detail?.address?.postalCode || '').trim();
  const city = String(detail?.city || '').trim();
  if (!street && !postal) return '';
  const normalize = (value) => String(value || '').trim().toLocaleLowerCase('sv-SE').replace(/\s+/g, ' ');
  const duplicates = new Set([normalize(postal), normalize(city), normalize([postal, city].filter(Boolean).join(' '))].filter(Boolean));
  const cleanStreet = street.split(',').map((part) => part.trim()).filter((part) => part && !duplicates.has(normalize(part))).join(', ');
  const tail = [postal, city].filter(Boolean).join(' ');
  if (!cleanStreet) return tail;
  if (!tail || normalize(cleanStreet).includes(normalize(tail))) return cleanStreet;
  return [cleanStreet, tail].filter(Boolean).join(', ');
}

const trackIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6-5.2 6-11a6 6 0 1 0-12 0c0 5.8 6 11 6 11z"/><ellipse cx="12" cy="10" rx="3.2" ry="1.8"/></svg>`;
const trackBackIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20v-7a4 4 0 0 0-4-4H4"/><path d="M9 14 4 9l5-5"/></svg>`;

const statisticsNavIcon = `<svg class="nav-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M224,48H32a8,8,0,0,0-8,8V192a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A8,8,0,0,0,224,48ZM40,112H80v32H40Zm56,0H216v32H96ZM216,64V96H40V64ZM40,160H80v32H40Zm176,32H96V160H216v32Z"/></svg>`;
const analysisNavIcon = `<svg class="nav-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M214.86,180.12a8,8,0,0,1-11,2.74L136,142.13V216a8,8,0,0,1-16,0V142.13L52.12,182.86a8,8,0,1,1-8.23-13.72L112.45,128,43.89,86.86a8,8,0,1,1,8.23-13.72L120,113.87V40a8,8,0,0,1,16,0v73.87l67.88-40.73a8,8,0,1,1,8.23,13.72L143.55,128l68.56,41.14A8,8,0,0,1,214.86,180.12Z"/></svg>`;
const gamesNavIcon = `<svg class="nav-icon" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm40-68a28,28,0,0,1-28,28h-4v8a8,8,0,0,1-16,0v-8H104a8,8,0,0,1,0-16h36a12,12,0,0,0,0-24H116a28,28,0,0,1,0-56h4V72a8,8,0,0,1,16,0v8h16a8,8,0,0,1,0,16H116a12,12,0,0,0,0,24h24A28,28,0,0,1,168,148Z"/></svg>`;

const alignedCss = `
<style id="kentaurai-aligned-ui-v063">
.shell{padding-bottom:calc(106px + env(safe-area-inset-bottom))!important}
.bottom-nav{padding-top:9px!important;padding-bottom:calc(9px + env(safe-area-inset-bottom))!important}
.bottom-inner{width:100%!important;max-width:720px!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:6px!important;align-items:center!important}
.nav-item{min-width:0!important;min-height:70px!important;padding:9px 4px 8px!important;border-radius:15px!important;font-size:13px!important;font-weight:600!important;line-height:1.1!important;display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:7px!important}
.nav-icon{width:27px!important;height:27px!important;margin:0!important;flex:0 0 auto!important}
.statistics-category-nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));height:40px;background:#11110f;border:1px solid var(--line);border-radius:10px;overflow:hidden;margin-bottom:22px}
.statistics-category-btn{border:0;border-right:1px solid var(--line);background:#11110f;color:#938d84;padding:0 8px;cursor:pointer;font-size:12px;font-weight:600;min-width:0;height:100%;display:flex;align-items:center;justify-content:center}
.statistics-category-btn:last-child{border-right:0}
.statistics-category-btn:hover{color:var(--text);background:#161512}
.statistics-category-btn.active{background:#b7ac9c;color:#1a1713}
@media(max-width:620px){.statistics-category-btn{font-size:10px;padding:0 3px}}
.settings-button{width:32px!important;height:32px!important;padding:5px!important;align-self:center!important}
.settings-button svg{width:21px!important;height:21px!important}
@media(max-width:760px){.shell{padding-bottom:calc(110px + env(safe-area-inset-bottom))!important}.bottom-nav{padding-top:9px!important;padding-bottom:calc(9px + env(safe-area-inset-bottom))!important}.bottom-inner{gap:4px!important}.nav-item{min-height:72px!important;padding:9px 2px 8px!important;border-radius:15px!important;font-size:13px!important;line-height:1.1!important;gap:7px!important}.nav-icon{width:28px!important;height:28px!important;margin:0!important}.top-inner{position:relative!important}.settings-button{right:12px!important;top:10px!important;width:32px!important;height:32px!important;padding:5px!important}.settings-button svg{width:21px!important;height:21px!important}.brand{padding-right:42px!important}}
@media(max-width:420px){.bottom-nav{padding-top:8px!important;padding-bottom:calc(8px + env(safe-area-inset-bottom))!important}.bottom-inner{gap:3px!important}.nav-item{min-height:68px!important;font-size:12px!important;gap:6px!important}.nav-icon{width:26px!important;height:26px!important}}
@media(max-width:620px){.stat-table-scroll{overflow-x:visible!important}.stat-filter-table{width:100%!important;table-layout:fixed!important}.stat-filter-table th,.stat-filter-table td{padding:9px 3px!important;white-space:nowrap!important;overflow:hidden!important;text-overflow:clip!important}.stat-filter-table th{font-size:6.8px!important;letter-spacing:.025em!important}.stat-filter-table td{font-size:9px!important;font-variant-numeric:tabular-nums!important}.stat-filter-table th:first-child,.stat-filter-table td:first-child{width:27%!important;padding-left:7px!important}.stat-filter-table th:not(:first-child),.stat-filter-table td:not(:first-child){width:14.6%!important;text-align:right!important}.stat-filter-table th:last-child,.stat-filter-table td:last-child{padding-right:7px!important}}
.settings-row{grid-template-columns:1fr!important;gap:7px!important;align-items:stretch!important;padding:14px 0!important}
.settings-row-output{grid-column:auto!important;color:#aaa39a!important}
.settings-row-status{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-top:3px;padding-top:9px;border-top:1px solid var(--line-soft);font-size:11px}
.settings-row-status-label{color:var(--muted);font-size:9px;text-transform:uppercase;letter-spacing:.08em;font-weight:650}
.status-pill{border:0!important;border-radius:0!important;background:transparent!important;padding:0!important;min-width:0!important;text-align:right!important;font-size:11px!important;font-weight:650!important;line-height:1.2!important;text-transform:none!important;letter-spacing:0!important}
.status-pill.working,.status-pill.success,.status-pill.running{color:#a8bda4!important}.status-pill.warning,.status-pill.error{color:#d4a49a!important}.status-pill.unknown{color:#aaa39a!important}
.horse-start-section+.horse-start-section{margin-top:20px}.horse-start-group-title{font-size:10px;text-transform:uppercase;letter-spacing:.11em;color:var(--muted);font-weight:650;margin:0 0 9px 2px}.horse-start-group-title.upcoming{color:var(--accent-soft)}.horse-start-table{overflow:hidden}.horse-start-head,.horse-start-summary{display:grid;grid-template-columns:95px minmax(150px,1.65fr) 90px 120px 105px 22px;gap:10px;align-items:center}.horse-start-head{padding:10px 14px;border-bottom:1px solid var(--line);background:#10100f;color:var(--muted);font-size:9px;text-transform:uppercase;letter-spacing:.06em;font-weight:650}.horse-start-entry{border-bottom:1px solid var(--line-soft)}.horse-start-entry:last-child{border-bottom:0}.horse-start-entry>summary{list-style:none;cursor:pointer;padding:14px;background:transparent}.horse-start-entry>summary::-webkit-details-marker{display:none}.horse-start-entry.upcoming>summary{background:#15130f}.horse-start-date,.horse-start-result,.horse-start-equipment{white-space:nowrap}.horse-start-date{font-size:12px;font-weight:550}.horse-start-race{font-size:13px;font-weight:600;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.horse-start-race small{display:block;margin-top:2px;color:var(--muted);font-size:10px;font-weight:450;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.horse-start-result{font-size:12px;font-weight:600}.horse-start-result.upcoming{color:var(--accent-soft)}.horse-start-equipment{font-size:11px;overflow:hidden;text-overflow:ellipsis}.horse-start-chevron{color:var(--muted);font-size:17px;line-height:1;text-align:right;transition:transform .15s ease}.horse-start-entry[open] .horse-start-chevron{transform:rotate(180deg)}.horse-start-entry .start-details{border-top:1px solid var(--line-soft);padding:13px;background:#11110f}.horse-start-short-date{display:none}
@media(max-width:620px){.horse-start-head,.horse-start-summary{grid-template-columns:48px minmax(60px,1fr) 42px 50px 46px 14px;gap:3px}.horse-start-head{padding:8px 6px;font-size:6.6px;letter-spacing:.02em}.horse-start-entry>summary{padding:11px 6px}.horse-start-date,.horse-start-result{font-size:8.4px}.horse-start-race{font-size:8.8px}.horse-start-race small{font-size:7.2px}.horse-start-equipment{font-size:7.8px}.horse-start-chevron{font-size:13px}.horse-start-wide-date{display:none}.horse-start-short-date{display:inline}}
.track-list-meta{display:flex;gap:10px;align-items:center;color:var(--muted);font-size:11px;margin-top:3px;flex-wrap:wrap}.track-list-meta span+span:before{content:'·';margin-right:10px;color:#5f5a53}.track-detail-icon{width:68px;height:68px;border-radius:16px;border:1px solid var(--line);background:linear-gradient(135deg,#24221e,#121210);display:grid;place-items:center;color:var(--accent-soft)}.track-detail-icon svg{width:31px;height:31px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.back svg{width:16px;height:16px;display:block}.track-description{font-size:13px;line-height:1.58;color:#c3bbb0}.track-analysis-filter-stack{grid-template-columns:repeat(2,minmax(0,1fr)) auto;align-items:end}.track-analysis-card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden}.track-analysis-card-head{padding:12px 14px;border-bottom:1px solid var(--line-soft);background:#10100f;font-size:12px;font-weight:600}.track-analysis-copy{position:relative;padding:14px 16px 14px 19px;color:#c8c0b5;font-size:12px;line-height:1.6}.track-analysis-copy:before{content:'';position:absolute;left:12px;top:13px;bottom:13px;width:2px;border-radius:2px;background:var(--accent)}.track-analysis-copy ul{margin:0;padding:0 0 0 22px}.track-analysis-copy li{margin:0 0 8px}.track-analysis-copy li:last-child{margin-bottom:0}.track-analysis-section{margin-top:18px}.track-analysis-section-title{font-size:12px;font-weight:600;margin:0 0 8px}.track-analysis-subtitle{font-size:10px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);font-weight:650;margin:13px 0 7px}.track-analysis-table-wrap{overflow-x:auto}.track-analysis-table{width:100%;border-collapse:collapse;table-layout:auto}.track-analysis-table th,.track-analysis-table td{padding:10px 9px;border-bottom:1px solid var(--line-soft);white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}.track-analysis-table th:first-child,.track-analysis-table td:first-child{text-align:left}.track-analysis-table th{font-size:8px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:650;background:#10100f}.track-analysis-table td{font-size:11px}.track-analysis-table td:first-child small{display:block;margin-top:2px;color:var(--muted);font-size:8px;font-weight:450}.track-analysis-table tr:last-child td{border-bottom:0}.track-analysis-delta{font-size:10px;color:#b9b1a6}.track-analysis-source{margin-top:16px;padding-top:12px;border-top:1px solid var(--line-soft);font-size:10px;line-height:1.55;color:var(--muted)}.track-analysis-source b{font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:#817a71;margin-right:7px}.track-analysis-source span+span:before{content:'·';margin:0 7px;color:#555149}.track-analysis-source .broadened{color:#c7aa7e}.track-analysis-empty-state{padding:18px;color:var(--muted);font-size:12px;line-height:1.55}.track-fact-groups{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.track-fact-block{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);overflow:hidden}.track-fact-block h3{margin:0;padding:12px 14px;border-bottom:1px solid var(--line-soft);background:#10100f;font-size:12px;font-weight:600}.track-compact-list{padding:0 14px}.track-compact-row{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:11px 0;border-bottom:1px solid var(--line-soft);font-size:12px}.track-compact-row:last-child{border-bottom:0}.track-compact-row>span{color:var(--muted)}.track-compact-row strong{font-weight:600;color:var(--text);text-align:right}.track-first-turn-value{display:inline-flex;align-items:center;justify-content:flex-end;gap:7px;flex-wrap:wrap}.track-status-mini{font-size:8px;line-height:1;text-transform:uppercase;letter-spacing:.055em;font-weight:650;border:1px solid #4b4132;border-radius:999px;padding:4px 6px;color:#c9ad82;background:#17130f}.track-status-mini.calculated{color:#aaa39a;border-color:#37342e;background:#121210}.track-first-turn-note{padding:10px 14px 12px;border-top:1px solid var(--line-soft);color:var(--muted);font-size:10px;line-height:1.5}.track-source-line{margin-top:-4px;color:var(--muted);font-size:10px;line-height:1.5}.track-source-line b{color:#b5ada2;font-weight:600}.track-source-line span{margin:0 6px;color:#5f5a53}.track-coverage-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line-soft)}.track-coverage-cell{background:var(--panel);padding:13px 14px}.track-coverage-cell .v{font-size:18px;font-weight:650}.track-coverage-cell .k{font-size:9px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-top:3px}.track-stats-toolbar{display:grid;gap:10px;margin:14px 0 15px}.track-stats-control-row{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:10px}.track-stats-period{display:flex;align-items:center;gap:8px;color:var(--muted);padding:5px 2px}.track-stats-period>span{font-size:9px;text-transform:uppercase;letter-spacing:.08em;font-weight:650}.track-stats-period-choice{position:relative;display:inline-flex}.track-stats-period select{appearance:none;-webkit-appearance:none;border:0;background:transparent;color:var(--accent-soft);font:inherit;font-size:13px;font-weight:650;padding:3px 18px 3px 0;cursor:pointer}.track-stats-chevron{position:absolute;right:0;top:50%;transform:translateY(-56%);pointer-events:none;color:var(--muted)}.track-stats-filter-toggle{border:0;background:transparent;color:var(--muted);display:flex;align-items:center;gap:6px;padding:7px 2px;cursor:pointer}.track-stats-filter-toggle.active,.track-stats-filter-toggle:hover{color:var(--accent-soft)}.track-stats-filter-toggle svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.track-stats-filter-count{font-size:10px;color:var(--accent-soft);font-weight:700}.track-filter-stack{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:9px;padding-top:12px;border-top:1px solid var(--line-soft)}.track-filter-stack .filter-block{min-width:0}.track-filter-stack .filter-label{font-size:9px;text-transform:uppercase;letter-spacing:.07em;color:var(--muted);margin-bottom:5px}.track-select{width:100%;min-height:39px;border:1px solid var(--line);background:#10100f;color:var(--text);border-radius:9px;padding:8px 30px 8px 9px;font-family:inherit;font-size:11px;font-weight:550}.track-select.active{border-color:#6a5336;color:var(--accent-soft);background:#17130f}.track-filter-reset{min-height:39px;border:0;background:transparent;color:var(--muted);padding:0 4px;font-size:11px;cursor:pointer;text-align:left}.track-filter-reset:hover{color:var(--text)}.track-contact-link{color:var(--accent-soft);text-decoration:none}.track-contact-link:hover{text-decoration:underline}.track-lane-table{width:100%;border-collapse:collapse;table-layout:fixed}.track-lane-table th,.track-lane-table td{padding:10px 10px;border-bottom:1px solid var(--line-soft);white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}.track-lane-table th:first-child,.track-lane-table td:first-child{text-align:left}.track-lane-table th{font-size:9px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:650;background:#10100f}.track-lane-table td{font-size:12px}.track-lane-table tr:last-child td{border-bottom:0}.track-data-note{font-size:11px;color:var(--muted);margin-top:10px;line-height:1.5}.track-home-row{width:100%;border:0;border-bottom:1px solid var(--line-soft);background:transparent;color:var(--text);display:flex;align-items:center;justify-content:space-between;gap:14px;padding:13px 15px;text-align:left;cursor:pointer}.track-home-row:last-child{border-bottom:0}.track-home-row:hover .track-home-name{color:var(--accent-soft)}.track-home-name{font-weight:550}.track-home-meta{font-size:11px;color:var(--muted);margin-top:2px}.track-home-open{font-size:12px;color:var(--muted)}
@media(max-width:900px){.track-filter-stack{grid-template-columns:repeat(3,minmax(0,1fr))}.track-analysis-filter-stack{grid-template-columns:repeat(2,minmax(0,1fr)) auto}}@media(max-width:620px){.track-analysis-filter-stack{grid-template-columns:1fr 1fr}.track-analysis-filter-stack .track-filter-reset{grid-column:1/-1}.track-analysis-table th{font-size:6.8px}.track-analysis-table td{font-size:9px;padding:9px 5px}.track-analysis-delta{font-size:8px}.track-detail-icon{width:58px;height:58px}.track-detail-icon svg{width:27px;height:27px}.track-fact-groups{grid-template-columns:1fr}.track-coverage-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.track-filter-stack{grid-template-columns:1fr 1fr}.track-select{font-size:11px;min-height:42px}.track-lane-table th,.track-lane-table td{padding:9px 3px;white-space:nowrap}.track-lane-table th{font-size:7px;letter-spacing:.02em}.track-lane-table td{font-size:9px}.track-lane-table th:first-child,.track-lane-table td:first-child{padding-left:7px}.track-lane-table th:last-child,.track-lane-table td:last-child{padding-right:7px}}

/* Travdata light-mode track pages: remove legacy dark panel headers. */
.track-fact-block,.track-analysis-card{background:#FFFFFF!important;border:1px solid #DCE2F0!important;box-shadow:0 5px 16px rgba(10,0,71,.04)!important}
.track-fact-block h3,.track-analysis-card-head{background:#EEF2FA!important;border-bottom:1px solid #DCE2F0!important;color:#0A0047!important;font-size:12px!important;font-weight:700!important}
.track-fact-block .track-compact-row strong,.track-analysis-card .track-analysis-copy,.track-brief-title{color:#0A0047!important}
.track-analysis-card .track-analysis-copy{padding:16px!important;line-height:1.6!important}
.track-analysis-card .track-analysis-copy:before{display:none!important}
.track-brief-subtitle{color:#545A75;font-size:11px;line-height:1.5;margin:5px 0 0}
.track-brief-list{list-style:none;padding:0!important;margin:0!important;display:grid;gap:12px}
.track-brief-list li{margin:0!important;color:#0A0047!important}
.track-brief-list strong{display:block;color:#0A0047;margin-bottom:3px}
.track-brief-source{font-size:11px;line-height:1.55;color:#545A75;margin-top:12px}
.track-brief-source a{color:#01019C!important;text-decoration:underline;text-underline-offset:2px;overflow-wrap:anywhere}

.track-brief{background:#FFFFFF!important;border:1px solid #DCE2F0!important;border-radius:14px!important;overflow:hidden!important}
.track-brief-header{padding:18px 20px 14px;border-bottom:1px solid #DCE2F0;background:#FFFFFF}
.track-brief-header h2{color:#0A0047!important;font-size:17px;font-weight:700;letter-spacing:-.01em;margin:0}
.track-brief-header p{margin:5px 0 0;color:#545A75;font-size:12px;line-height:1.55}
.track-brief-comparison{display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:17px 20px 10px}
.track-brief-comparison-item{background:#EEF2FA;border:1px solid #DCE2F0;border-radius:10px;padding:12px 14px}
.track-brief-comparison-item small{display:block;color:#545A75;font-size:10px;font-weight:600;margin-bottom:4px}
.track-brief-comparison-item strong{display:block;color:#0A0047;font-size:22px;font-weight:700;font-variant-numeric:tabular-nums}
.track-brief-comparison-delta{grid-column:1/-1;color:#545A75;font-size:11px;padding:0 2px}
.track-brief-facts{padding:10px 20px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0}
.track-brief-facts span{display:block;background:#FFFFFF;border:1px solid #DCE2F0;border-radius:9px;padding:9px 11px}
.track-brief-facts small{display:block;color:#545A75;font-size:10px;font-weight:550}
.track-brief-facts strong{display:block;color:#0A0047;font-size:12px;font-weight:650;margin-top:3px}
.track-brief-narrative{padding:4px 20px 10px}
.track-brief-section{padding:14px 0;border-bottom:1px solid #E8EDF7}
.track-brief-section:last-child{border-bottom:0}
.track-brief-section h3{margin:0 0 7px;font-size:12px;color:#0A0047;font-weight:700}
.track-brief-section p{margin:0;color:#343955;font-size:12px;line-height:1.7}
.track-brief-source{margin:0!important;padding:14px 20px 18px!important;border-top:1px solid #DCE2F0!important;background:#F7F9FD;color:#545A75;font-size:10px;line-height:1.6}
.track-brief-source>strong{display:block;color:#0A0047;font-size:10px;margin-bottom:6px}
.track-brief-source p{margin:8px 0 0;color:#545A75}
.track-brief-source a{color:#01019C!important;text-decoration:underline;text-underline-offset:2px;overflow-wrap:anywhere}
@media(min-width:700px){.track-brief-facts{grid-template-columns:repeat(4,minmax(0,1fr))}}
@media(max-width:420px){.track-brief-header{padding:15px}.track-brief-comparison{gap:8px;padding:13px 15px 8px}.track-brief-facts{padding:8px 15px}.track-brief-narrative{padding:4px 15px 10px}.track-brief-source{padding:12px 15px!important}}

.track-detail-icon{background:#EEF2FA!important;border:1px solid #DCE2F0!important;color:#0070F3!important}
.track-lane-table th,.track-analysis-table th{background:#EEF2FA!important;color:#545A75!important}
.track-select{background:#FFFFFF!important;color:#0A0047!important;border:1px solid #DCE2F0!important}
.track-coverage-cell{background:#FFFFFF!important}
.track-description{color:#343955!important}
.track-source-line b{color:#343955!important}
.track-status-mini{background:#EEF2FA!important;color:#0A0047!important;border-color:#DCE2F0!important;font-size:9px!important}
.track-status-mini.calculated{background:#F7F9FD!important;color:#545A75!important;border-color:#DCE2F0!important}
</style>`;

const alignedScript = `
<script id="kentaurai-aligned-ui-script-v063">
(function(){
// Must initialize before any optional UI enhancement can fail.
let trackPanelRequest=0;
const TRACK_ICON=${JSON.stringify(trackIcon)};
const TRACK_BACK_ICON=${JSON.stringify(trackBackIcon)};
const STATISTICS_NAV_ICON=${JSON.stringify(statisticsNavIcon)};
const ANALYSIS_NAV_ICON=${JSON.stringify(analysisNavIcon)};
const GAMES_NAV_ICON=${JSON.stringify(gamesNavIcon)};
const TRACK_STL_OPTIONS=${JSON.stringify(STL_CLASS_OPTIONS)};
const TRACK_RACE_TYPE_OPTIONS=${JSON.stringify(RACE_TYPE_OPTIONS)};
const TRACK_FILTER_ICON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h10M18 7h2M14 4v6M4 17h2M10 17h10M10 14v6"/></svg>';
const TRACK_COUNTRIES={SE:'Sverige',NO:'Norge',DK:'Danmark',FI:'Finland',DE:'Tyskland',FR:'Frankrike',IT:'Italien',NL:'Nederländerna',BE:'Belgien',EE:'Estland',LV:'Lettland',LT:'Litauen',US:'USA',CA:'Kanada'};
const STATISTICS_PAGES=['trainers','horses','drivers','tracks'];
state.trackOffsets=state.trackOffsets||0;state.trackDetail=state.trackDetail||null;state.trackTab=state.trackTab||'overview';state.trackFilters=state.trackFilters||{};state.trackAnalysisFilters=state.trackAnalysisFilters||{};state.trackAnalysisFilterOpen=state.trackAnalysisFilterOpen||{};state.trackFilterOpen=state.trackFilterOpen||{};state.trackTrainerOffsets=state.trackTrainerOffsets||{};state.statisticsPage=STATISTICS_PAGES.includes(state.statisticsPage)?state.statisticsPage:'horses';

const priorAlignedSetNav=setNav;
setNav=function(page){priorAlignedSetNav(STATISTICS_PAGES.includes(page)?'statistics':page)};

function statisticsCategoryNav(active){
  return '<div class="statistics-category-nav" aria-label="Statistikområden">'+[
    ['trainers','Tränare'],['horses','Hästar'],['drivers','Kuskar'],['tracks','Bana']
  ].map(([page,label])=>'<button type="button" class="statistics-category-btn '+(page===active?'active':'')+'" data-statistics-page="'+page+'" '+(page===active?'aria-current="page"':'')+'>'+label+'</button>').join('')+'</div>';
}
function bindStatisticsCategoryNav(){
  document.querySelectorAll('[data-statistics-page]').forEach(button=>button.onclick=()=>{
    const page=button.dataset.statisticsPage;
    if(!STATISTICS_PAGES.includes(page))return;
    cancelRankingLifecycle();
    cancelEntityListLifecycle();
    state.statisticsPage=page;
    state.detail=null;state.gameDetail=null;state.gameSystemId=null;state.trackDetail=null;
    if(page==='tracks')renderTracks();
    else{state.tab='list';renderEntityList(page);}
  });
}
function syncStatisticsCategoryNav(){
  if(STATISTICS_PAGES.includes(state.page))state.statisticsPage=state.page;
  const shouldShow=STATISTICS_PAGES.includes(state.page)&&!state.settingsOpen&&!state.detail&&!state.trackDetail;
  const existing=app.querySelector('.statistics-category-nav');
  if(!shouldShow){if(existing)existing.remove();return}
  if(!existing){app.insertAdjacentHTML('afterbegin',statisticsCategoryNav(state.page));bindStatisticsCategoryNav();return}
  existing.querySelectorAll('[data-statistics-page]').forEach(button=>{
    const active=button.dataset.statisticsPage===state.page;
    button.classList.toggle('active',active);
    if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
  });
}
const statisticsNavObserver=new MutationObserver(()=>syncStatisticsCategoryNav());
statisticsNavObserver.observe(app,{childList:true});

function alignPrimaryNavigation(){
  const inner=document.querySelector('.bottom-inner');if(!inner)return;
  const startIcon=inner.querySelector('[data-page="start"] .nav-icon')?.outerHTML||'';
  inner.innerHTML='<button class="nav-item" data-page="start">'+startIcon+'Trend</button>'+
    '<button class="nav-item" data-page="statistics">'+STATISTICS_NAV_ICON+'Statistik</button>'+
    '<button class="nav-item" data-page="analysis">'+ANALYSIS_NAV_ICON+'Analys</button>'+
    '<button class="nav-item" data-page="games">'+GAMES_NAV_ICON+'Spel</button>';
  inner.querySelector('[data-page="start"]').onclick=()=>{cancelRankingLifecycle();cancelEntityListLifecycle();state.trackDetail=null;renderStart()};
  inner.querySelector('[data-page="statistics"]').onclick=()=>{
    cancelRankingLifecycle();cancelEntityListLifecycle();state.detail=null;state.gameDetail=null;state.gameSystemId=null;state.trackDetail=null;
    const page=STATISTICS_PAGES.includes(state.statisticsPage)?state.statisticsPage:'horses';
    if(page==='tracks')renderTracks();else renderEntityList(page);
  };
  inner.querySelector('[data-page="analysis"]').onclick=()=>{cancelRankingLifecycle();cancelEntityListLifecycle();state.trackDetail=null;window.__kentauraiAnalysis?.render()};
  inner.querySelector('[data-page="games"]').onclick=()=>{cancelRankingLifecycle();cancelEntityListLifecycle();state.trackDetail=null;state.gameTab=state.gameTab||'upcoming';state.gameSystemId=null;renderGames()};
  setNav(state.page||'start');
}
alignPrimaryNavigation();

const priorAlignedOpenDetail=openDetail;
openDetail=async function(page,id){if(STATISTICS_PAGES.includes(page))state.statisticsPage=page;return priorAlignedOpenDetail(page,id)};
const priorAlignedRenderEntityList=renderEntityList;
renderEntityList=async function(page){if(!['list','stats'].includes(state.tab))state.tab='list';if(STATISTICS_PAGES.includes(page))state.statisticsPage=page;return priorAlignedRenderEntityList(page)};
function statusWords(status){return ({working:'Fungerar',success:'Klar',warning:'Fel upptäckt',error:'Fel upptäckt',running:'Pågår',unknown:'Ingen körning ännu',never_run:'Ingen körning ännu',waiting:'Väntar',completed:'Klar',error_retrying:'Fel upptäckt',action_required:'Åtgärd krävs'})[status]||status}statusText=statusWords;
function alignSettingsStatuses(){document.querySelectorAll('.settings-row').forEach(row=>{const pill=row.querySelector(':scope > .status-pill');if(!pill||row.querySelector(':scope > .settings-row-status'))return;const status=pill.className.split(/\\s+/).find(x=>['working','success','warning','error','running','unknown'].includes(x));if(status)pill.textContent=statusWords(status);const bottom=document.createElement('div');bottom.className='settings-row-status';const label=document.createElement('span');label.className='settings-row-status-label';label.textContent='Status';bottom.append(label,pill);row.append(bottom)})}
// Settings renderData lives in a separate IIFE, so never reference it directly.
// Observe only direct #app replacements (not nested row mutations) to keep
// Settings status alignment and avoid a recursive MutationObserver loop.
const settingsStatusObserver=new MutationObserver(()=>{if(state.settingsOpen&&state.settingsTab==='data')alignSettingsStatuses()});
settingsStatusObserver.observe(app,{childList:true});

const priorAlignedStartCards=startCards;
function alignedShoe(value,barefoot){const text=String(value??'').trim().toLowerCase();if(['barefoot','barfota'].includes(text)||barefoot===true||barefoot===1)return 'Barfota';if(['shod','shoes','shoe','skor','with_shoes'].includes(text)||barefoot===false||barefoot===0)return 'Med skor';return value||null}
function alignedShoes(eq){if(!eq)return '—';const front=alignedShoe(eq.shoesFront,eq.barefootFront),rear=alignedShoe(eq.shoesRear,eq.barefootRear);if(front==='Barfota'&&rear==='Barfota')return 'Barfota';if(front==='Med skor'&&rear==='Med skor')return 'Med skor';if(front==='Barfota'&&rear==='Med skor')return 'Barfota fram';if(front==='Med skor'&&rear==='Barfota')return 'Barfota bak';return [front,rear].filter(Boolean).join(' / ')||'—'}
function alignedSulky(value){const v=String(value||'').toLowerCase();if(['regular','normal','standard'].includes(v))return 'Vanlig';if(['american','american bike','bike'].includes(v))return 'Amerikansk';return value||'—'}
function alignedUpcoming(r){const status=String(r.race_status||'').toLowerCase();if(['upcoming','running','live'].includes(status))return true;if(r.placing!=null||r.placing_text||r.result_status)return false;if(r.race_date){const today=new Date();const key=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');if(r.race_date>key)return true}return false}
function alignedResult(r,upcoming){if(upcoming)return 'Kommande';if(r.scratched)return 'Struken';if(r.disqualified)return 'Diskad';return r.placing_text||r.placing||'—'}
function shortStartDate(value){if(!value)return '—';const d=new Date(value+'T12:00:00Z');if(Number.isNaN(d.getTime()))return value;return new Intl.DateTimeFormat('sv-SE',{day:'numeric',month:'short'}).format(d)}
function startMeta(r){return [(r.game_type?(r.game_type+(r.leg_number?'-'+r.leg_number:'')):null),r.distance_m?num(r.distance_m)+' m':null,localStartMethod(r.start_method)].filter(Boolean).join(' · ')}
function horseStartTableGroup(label,rows,details,upcoming){if(!rows.length)return '';return '<section class="horse-start-section"><div class="horse-start-group-title '+(upcoming?'upcoming':'')+'">'+label+'</div><div class="card horse-start-table"><div class="horse-start-head"><div>Datum</div><div>Lopp</div><div>Resultat</div><div>Skor</div><div>Vagn</div><div></div></div>'+rows.map(({r,index})=>'<details class="horse-start-entry '+(upcoming?'upcoming':'')+'"><summary class="horse-start-summary"><div class="horse-start-date"><span class="horse-start-wide-date">'+esc(dateSv(r.race_date))+'</span><span class="horse-start-short-date">'+esc(shortStartDate(r.race_date))+'</span></div><div class="horse-start-race">'+esc(r.track_name||'Okänd bana')+'<small>'+esc(startMeta(r))+'</small></div><div class="horse-start-result '+(upcoming?'upcoming':'')+'">'+esc(alignedResult(r,upcoming))+'</div><div class="horse-start-equipment">'+esc(alignedShoes(r.equipment))+'</div><div class="horse-start-equipment">'+esc(alignedSulky(r.equipment?.sulkyType))+'</div><div class="horse-start-chevron">⌄</div></summary>'+details[index]+'</details>').join('')+'</div></section>'}
function horseStartTable(detail){const rows=detail.starts||[];if(!rows.length)return empty('Inga starter att visa','Databasen har ännu inga starter kopplade till denna profil.');const template=document.createElement('template');template.innerHTML=priorAlignedStartCards(detail);const details=[...template.content.querySelectorAll('.start-card')].map(card=>card.querySelector('.start-details')?.outerHTML||'<div class="start-details"></div>');const indexed=rows.map((r,index)=>({r,index}));const upcoming=indexed.filter(x=>alignedUpcoming(x.r));const previous=indexed.filter(x=>!alignedUpcoming(x.r));return '<div class="horse-start-history">'+horseStartTableGroup('Kommande lopp',upcoming,details,true)+horseStartTableGroup('Tidigare starter',previous,details,false)+'</div>'}startCards=function(detail){if(state.detail?.page==='horses'&&state.tab==='starts')return horseStartTable(detail);return priorAlignedStartCards(detail)};
function trackPager(data,prefix){return pager({...data,items:data.items||[]},prefix)}
async function renderTracks(){
  const requestId=++trackPanelRequest;cancelRankingLifecycle();cancelEntityListLifecycle();
  state.detail=null;state.gameDetail=null;state.gameSystemId=null;state.trackDetail=null;state.page='tracks';state.trackTab='overview';setNav('tracks');
  const offset=Number(state.trackOffsets||0);
  app.innerHTML=heading('Banor','Utforska banor och banstatistik.')+tabs([['list','Lista']],'list')+'<div class="card stat-filter-loading" role="status">Läser banor…</div>';
  try{
    const data=await trackApiWithTimeout('/tracks?limit=20&offset='+offset);
    if(requestId!==trackPanelRequest||state.page!=='tracks'||state.trackDetail)return;
    if(!data||!Array.isArray(data.items)||!Number.isFinite(Number(data.total))||!Number.isFinite(Number(data.limit))||Number(data.limit)<=0)throw new Error('invalid_track_list');
    if(data.total>0&&!data.items.length&&offset>0){
      const corrected=Math.max(0,Math.floor((data.total-1)/data.limit)*data.limit);if(corrected===offset)throw new Error('track_list_pagination_stalled');state.trackOffsets=corrected;return renderTracks();
    }
    const rows=data.items.length?'<div class="card entity-list">'+data.items.map(item=>'<button class="entity-row" data-track-id="'+esc(item.id)+'"><span><span class="entity-name">'+esc(item.name)+'</span><span class="track-list-meta">'+(item.city?'<span>'+esc(item.city)+'</span>':'')+'<span>'+num(item.races)+' lopp i databasen</span></span></span><span class="chevron">›</span></button>').join('')+'</div>':empty('Inga banor att visa','Databasen har ännu inga banor.');
    app.innerHTML=heading('Banor','Utforska banor och banstatistik.')+tabs([['list','Lista']],'list')+rows+trackPager(data,'track');
    document.querySelectorAll('[data-track-id]').forEach(x=>x.onclick=()=>openTrackDetail(x.dataset.trackId));
    const prev=document.getElementById('trackprevPage'),next=document.getElementById('tracknextPage');
    if(prev)prev.onclick=()=>{state.trackOffsets=Math.max(0,data.offset-data.limit);renderTracks()};
    if(next)next.onclick=()=>{state.trackOffsets=data.offset+data.limit;renderTracks()};
    patchTrackHistory(null,'overview');
  }catch(error){
    if(requestId!==trackPanelRequest||state.page!=='tracks'||state.trackDetail)return;
    app.innerHTML=heading('Banor','Utforska banor och banstatistik.')+'<div class="track-analysis-empty-state" role="alert">Banlistan kunde inte hämtas. Försök igen.</div><button type="button" class="segment-btn" id="retryTrackList">Försök igen</button>';
    document.getElementById('retryTrackList').onclick=()=>renderTracks();
  }
}
function trackCountry(code){return TRACK_COUNTRIES[String(code||'').toUpperCase()]||code||null}
function trackValue(value,unit,digits=0){if(value==null)return null;const formatted=digits?dec(value,digits):num(value);return unit==='%'?formatted+'%':formatted+(unit?' '+unit:'')}
function trackCompactRows(rows){const visible=rows.filter(([,value])=>value!==null&&value!==undefined&&value!=='');if(!visible.length)return '';return '<div class="track-compact-list">'+visible.map(([label,value])=>'<div class="track-compact-row"><span>'+esc(label)+'</span><strong>'+value+'</strong></div>').join('')+'</div>'}
function trackFactBlock(title,rows,note=''){const body=trackCompactRows(rows);if(!body)return '';return '<section class="track-fact-block"><h3>'+esc(title)+'</h3>'+body+(note?'<div class="track-first-turn-note">'+esc(note)+'</div>':'')+'</section>'}
function trackOpenStretch(value){if(value==null)return null;const lanes=Number(value);return lanes>0?lanes+' spår':'Nej'}
function trackFirstTurnRows(items){const rows=items||[];if(!rows.length)return [];const counts=new Map();rows.forEach(x=>counts.set(x.raceDistanceM,(counts.get(x.raceDistanceM)||0)+1));return rows.map(x=>{const method=counts.get(x.raceDistanceM)>1?(x.startMethod==='auto'?' · Autostart':x.startMethod==='volt'?' · Voltstart':''):'';const status=x.evidenceType==='calculated'?'<em class="track-status-mini calculated">Beräknat</em>':'<em class="track-status-mini">Verifierat</em>';return [x.raceDistanceM+' m'+method,'<span class="track-first-turn-value">'+trackValue(x.distanceToFirstTurnM,'m',Number.isInteger(x.distanceToFirstTurnM)?0:1)+' '+status+'</span>']})}
function trackPhysicalProfile(detail){const p=detail.profile||{};const blocks=[
  trackFactBlock('Grundmått',[['Banalängd',trackValue(p.lapLengthM,'m')],['Upplopp',trackValue(p.homeStretchM,'m')]]),
  trackFactBlock('Start & bredd',[['Bredd vid 1640',trackValue(p.width1640M,'m',1)],['Bredd vid 2140',trackValue(p.width2140M,'m',1)],['Vinklad startbilsvinge',p.angledMobileWing==null?null:(p.angledMobileWing?'Ja':'Nej')],['Open stretch',trackOpenStretch(p.openStretchLanes)]]),
  trackFactBlock('Till första sväng',trackFirstTurnRows(p.firstTurnDistances),'Visar lagrade distanser för banan. Beräknade värden bygger på verifierad ban-geometri och faktisk startpunkt.'),
  trackFactBlock('Kurvradier',[['Stor kurvradie',trackValue(p.largeCurveRadiusM,'m',1)],['Kurva 1',trackValue(p.firstTurnRadiusM,'m',1)],['Kurva 2',trackValue(p.secondTurnRadiusM,'m',1)]]),
  trackFactBlock('Dosering',[['Kurva 1',trackValue(p.firstTurnBankingPercent,'%',1)],['Kurva 2',trackValue(p.secondTurnBankingPercent,'%',1)]])
].filter(Boolean);return blocks.length?'<div class="track-fact-groups">'+blocks.join('')+'</div>':''}
function trackEvidence(detail){const e=detail.profile?.evidence||{};if(!e.latestVerifiedAt&&!e.layoutEffectiveFrom)return '';const parts=[];if(e.latestVerifiedAt)parts.push('<b>Senast verifierad</b> '+esc(dateSv(String(e.latestVerifiedAt).slice(0,10))));if(e.layoutEffectiveFrom)parts.push('<b>Layout från</b> '+esc(dateSv(e.layoutEffectiveFrom)));if(e.hasCalculated)parts.push('<b>Datagrund</b> verifierade mått + beräkningar');else if(e.hasVerified)parts.push('<b>Datagrund</b> verifierade mått');return '<div class="track-source-line">'+parts.join('<span>·</span>')+'</div>'}
function trackCoverage(detail){
  if(detail.coverageReady===false){
    const text=detail.coverageError
      ? '<div class="track-analysis-empty-state" role="alert">Banprofilen är tillgänglig, men historisk datatäckning kunde inte läsas.</div><button type="button" class="segment-btn" id="retryTrackCoverage">Försök läsa datatäckning igen</button>'
      : '<div class="card stat-filter-loading" role="status">Läser historisk datatäckning separat…</div>';
    return '<section class="data-section"><div class="data-section-head"><h2>Datatäckning</h2></div>'+text+'</section>';
  }
  const c=detail.coverage||{};const rows=[['Lopp',c.races],['Lopp med resultat',c.racesWithResults],['Starter',c.starts],['Starter med resultat',c.resultStarts],['Första lopp',c.firstRaceDate?dateSv(c.firstRaceDate):'—'],['Senaste lopp',c.lastRaceDate?dateSv(c.lastRaceDate):'—']];return '<section class="data-section"><div class="data-section-head"><h2>Datatäckning</h2></div><div class="track-coverage-grid">'+rows.map(([label,value])=>'<div class="track-coverage-cell"><div class="v">'+esc(value==null?'—':typeof value==='number'?num(value):value)+'</div><div class="k">'+esc(label)+'</div></div>').join('')+'</div></section>'}
function safeTrackWebsite(value){if(!value)return null;try{const url=new URL(String(value));return url.protocol==='https:'?url.toString():null}catch{return null}}
${formatTrackAddress.toString()}
function trackContact(detail){const address=formatTrackAddress(detail),website=safeTrackWebsite(detail.websiteUrl);if(!address&&!website)return '';const addressHtml=address?'<div class="data-item"><div class="data-label">Adress</div><div class="data-value">'+esc(address)+'</div></div>':'';const websiteHtml=website?'<div class="data-item"><div class="data-label">Hemsida</div><div class="data-value"><a class="track-contact-link" href="'+esc(website)+'" target="_blank" rel="noopener noreferrer">Öppna hemsida ↗</a></div></div>':'';return '<section class="data-section track-contact-section"><div class="data-section-head"><h2>Kontakt & plats</h2></div><div class="data-grid">'+addressHtml+websiteHtml+'</div></section>'}
function trackOverview(detail){const p=detail.profile||{},measured=trackPhysicalProfile(detail),pending=detail.profileFactsReady===false;const explanation=!measured&&!pending?'<div class="track-analysis-empty-state">Banans grundmått saknas i det verifierade underlaget. Antalet lagrade lopp innebär inte att banans fysiska mått är kända.</div>':'';const factsState=pending?(detail.profileFactsError?'<div class="track-analysis-empty-state" role="alert">Detaljerade banmått kunde inte hämtas. Grundprofilen är fortfarande tillgänglig.</div><button type="button" class="segment-btn" id="retryTrackProfileFacts">Försök läsa banmått igen</button>':'<div class="card stat-filter-loading" role="status">Läser detaljerade banmått separat…</div>'):'';return '<div class="data-groups">'+(measured||explanation)+factsState+trackEvidence(detail)+trackCoverage(detail)+trackContact(detail)+(p.startNotes?'<section class="data-section"><div class="data-section-head"><h2>Startnoteringar</h2></div><div class="card-pad track-description">'+esc(p.startNotes)+'</div></section>':'')+'</div>'}


// Curated public source references. Descriptions are contextual observations, NOT calculated rankings.
// All Swedish track profiles still use the existing verified track measurements from /profile-facts.
// Static public observations; never substitute these for official race-result aggregates.
const TRACK_EDITORIAL={
 'åby':{
  summary:'Två open stretch-spår ger hästar i rygg på ledaren en ovanligt tydlig väg fram invändigt. Det kan påverka spetskörningen: att släppa ledningen behöver inte vara en nackdel om ekipaget får en bra rygg.',
  angle:'Titta på vilka som kan nå spets eller rygg ledaren. Vid hård spetskörning behöver du också väga in om hästar längre bak kan komma in i loppet.',
  source:'Svensk Travsport – Åby',url:'https://www.travsport.se/vara-travbanor/sodra-sverige/aby',
  study:'ATG:s analys från mars 2025 visar att innerspåret i autostart över kort distans hade 9,7 % av de harmoniserade segrarna på Åby – exakt samma andel som rikets jämförelseurval. Open stretch betyder alltså inte att spår 1 alltid överpresterar.',
  studyUrl:'https://www.atg.se/nyheter/250320-v75-statistik-spar-1-en-falla-for-spelarna'
 },
 'axevalla':{
  summary:'Axevallas 227 meter långa upplopp ger avslutare gott om tid att utmana. Hästar som kan gå en lång speed eller avsluta starkt får större möjlighet att göra sig gällande än om mållinjen kommer snabbt efter sista sväng.',
  angle:'Värdera om favoriten verkligen kan dämpa tempot i spets, eller om en stark häst kan komma fram utvändigt med krafter kvar.',
  source:'Svensk Travsport – Axevalla',url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/axevalla'
 },
 'jägersro':{
  summary:'Jägersro kombinerar ett 190 meter långt upplopp med vinklad startbilsvinge. Det kan hjälpa startsnabba ekipage i ytterspåren att komma iväg bättre än bakom en rak vinge.',
  angle:'I autolopp är spetsstriden ofta viktig att reda ut. Skilj på en häst som kan öppna snabbt och en som verkligen kan hålla tempot hela vägen.',
  source:'Svensk Travsport – Jägersro',url:'https://www.travsport.se/vara-travbanor/sodra-sverige/jagersro'
 },
 'solvalla':{
  summary:'Solvalla har ett upplopp kring 200 meter och saknar open stretch. Hästar på innerspår bakom ledaren behöver komma loss för att utnyttja sin avslutning.',
  angle:'Bedöm spetschansen ihop med möjligheten att få fritt spår i rätt tid. I jämna lopp kan en instängd häst vara lika intressant som en stark spurtare.',
  source:'Svensk Travsport – Solvalla',url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/solvalla'
 },
 'mantorp':{
  summary:'Mantorps korta upplopp, 177 meter, gör positionen inför sista sväng extra intressant. Banan har dessutom fått andra startförutsättningar sedan en modernare startbil började användas.',
  angle:'Var försiktig med gamla spårtabeller i autostart. Spår långt ut på vingen kan vara mer konkurrenskraftiga än tidigare resultat antyder.',
  source:'Svensk Travsport – Mantorp',url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/mantorp',
  study:'ATG:s genomgång i mars 2024 jämförde 2 140 meter autostart före och efter startbilsbytet 2020. Spår 8 stod för 10 % av segrarna i det nyare urvalet, jämfört med 7 % tidigare. Det nyare underlaget var 322 lopp och ska därför tolkas försiktigt.',
  studyUrl:'https://www.atg.se/nyheter/240307-v75-statistik-gynnsamma-ytterspar-pa-mantorp'
 },
 'åmål':{
  summary:'Åmål har Sveriges kortaste upplopp, 105 meter, och ett open stretch-spår. Hästar som går in i sista sväng långt bak har kort tid på sig att hinna fram.',
  angle:'Sök ekipage som kan få ett bra läge tidigt, men glöm inte rygg ledaren – open stretch kan öppna ett invändigt alternativ.',
  source:'Svensk Travsport – Åmål',url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/amal'
 },
 'skellefteå':{
  summary:'Skellefteås 175 meter långa upplopp är relativt kort, men banan har ett open stretch-spår. Det ger rygg ledaren ett alternativ invändigt även när ledaren försvarar spets.',
  angle:'Position in i sista sväng blir viktig. Leta efter hästar som kan få ledningen eller en gynnsam rygg utan att behöva runda hela fältet.',
  source:'Svensk Travsport – Skellefteå',url:'https://www.travsport.se/vara-travbanor/norra-sverige/skelleftea'
 },
 'tingsryd':{
  summary:'Tingsryd är en milebana på 1 609 meter, med hela 285 meters upplopp enligt Svensk Travsport. Den ovanliga ovalen gör loppen svåra att jämföra rakt av med vanliga tusenmetersbanor.',
  angle:'Ett långt upplopp kan ge starka avslutare tid att hinna fram. Vid autostart måste du också väga in den vinklade startbilsvingen och den breda banan.',
  source:'Svensk Travsport – Tingsryd',url:'https://www.travsport.se/vara-travbanor/sodra-sverige/tingsryd'
 },
 'östersund':{
  summary:'Östersunds upplopp är 218 meter, vilket ger hästar med sparad speed tid att avsluta efter sista sväng. Utan open stretch behöver ekipagen bakom ledaren samtidigt få fritt spår.',
  angle:'Fråga inte bara vem som spetsar, utan även vem som kan få rätt ryggar och sätta in sin attack i tid.',
  source:'Svensk Travsport – Östersund',url:'https://www.travsport.se/vara-travbanor/norra-sverige/ostersund'
 },
 'romme':{
  summary:'Romme har 205 meters upplopp och rak startbilsvinge. Det ger gott om tid för en stark avslutare, men ett bra läge in i sista sväng är fortfarande viktigt.',
  angle:'Värdera startsnabbhet efter spår och hur loppet kan utvecklas om favoriten blir kvar utvändigt eller får ryggar.',
  source:'Svensk Travsport – Romme',url:'https://www.travsport.se/vara-travbanor/mellersta-sverige/romme'
 },
 'halmstad':{
  summary:'Halmstad har 203 meters upplopp och förhållandevis gott utrymme vid startplatserna. I snabba autolopp kan positionen genom första sväng bli avgörande för hur mycket kraft som finns kvar till upploppet.',
  angle:'Bedöm vilka som kan öppna snabbt utan att få en alltför tuff inledning. Banbredden i sig bevisar inte någon generell spårfördel.',
  source:'Svensk Travsport – Halmstad',url:'https://www.travsport.se/vara-travbanor/sodra-sverige/halmstad'
 },
 'arvika':{summary:"Arvika är en 800-metersbana med 114 meter upplopp. Den korta rakan gör att positionerna redan inför sista sväng får särskild betydelse.",angle:"Lägg vikt vid startsnabbhet och vilka ekipage som kan komma fram tidigt. En avslutare som sitter långt ned i kön behöver mycket klaff.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'bergsåker':{summary:"Bergsåker har 200 meters upplopp. Utan open stretch behöver en häst i rygg ledaren hitta lucka eller komma ut för att kunna utmana.",angle:"Se upp med att överskatta en smygresa: den är bara värdefull om hästen får fritt. Bedöm också vilka som orkar gå i spåren.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'boden':{summary:"Boden har en förhållandevis bred startyta och 200 meters upplopp. Det ger utrymme för positionering, men bredden säger inte automatiskt att ytterspår vinner oftare.",angle:"Analysera spetskampen separat för auto och volt. Väg startspår mot hästarnas verkliga startsnabbhet.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'bollnäs':{summary:"Bollnäs har 207 meters upplopp. Det ger en stark avslutare tid att utmana, även om en ledare som får bestämma tempot fortfarande kan vara svår att hinna ikapp.",angle:"Titta på vilka som kan avancera utan att bli hängande i tredjespår. En bra rygg inför sista sväng är ofta viktigare än bara en snabb sluttid.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'dannero':{summary:"Dannero har 200 meters upplopp och något smalare bana än flera större svenska travbanor. I ett tätt fält kan därför vägen ut ur en invändig position spela stor roll.",angle:"Väg möjligheten till fri väg mot risken att bli fast. Gör ingen generell slutsats om voltspår enbart utifrån banbredden.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'eskilstuna':{summary:"Sundbyholm i Eskilstuna har 182 meters upplopp, något kortare än rikssnittet. Hästar som kan gå in i sista sväng i främre träffen slipper ta in lika mycket på kort tid.",angle:"Leta efter tänkbara spets- och dödenshästar och bedöm om favoriten verkligen kan få sin önskade löpning.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'färjestad':{summary:"Färjestad har 177 meters upplopp. Det ökar betydelsen av att vara i ett slagkraftigt läge när fältet svänger in på upploppet.",angle:"Om en favorit måste runda många är det extra viktigt hur tidigt attacken kan sättas in. Övervärdera inte en bra avslutning från sen lucka.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'gävle':{summary:"Gävle har 178 meters upplopp och förhållandevis stor banbredd vid medeldistans. Det ger inte i sig högre segerchans från något särskilt spår.",angle:"Fokusera på vem som kan komma till spets och om det finns hästar som kan utmana utvändigt innan upploppet.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'hagmyren':{summary:"Hagmyrens upplopp mäter 170 meter. Slutsträckan är kort, vilket gör tempot och placeringen före sista kurvan särskilt intressanta.",angle:"Var försiktig med att förlita dig på en spurt från kön. En häst med förmåga att avancera varvet kvar kan vara mer intressant än en ren kortspeedare.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'hoting':{summary:"Hoting är en 800-metersbana med relativt smal banbredd och 160 meters upplopp. Den kortare ovalen skiljer sig från de vanliga tusenmetersbanorna.",angle:"Var uppmärksam på startmomentet, position och hur långt ekipaget kan behöva gå i ytterspåren.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'kalmar':{summary:"Kalmar har en ovanligt bred bana och 207 meters upplopp. Bredden kan ge mer utrymme i startskedet, men det går inte att härleda en exakt spårfördel ur banmåttet.",angle:"Analysera om ekipagen kan få en bra position utan att förbruka för mycket kraft genom första sväng.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'karlshamn':{summary:"Karlshamn är en 800-metersbana med 157 meters upplopp. På den korta ovalen blir det särskilt viktigt att inte hamna för långt bak när avgörandet närmar sig.",angle:"Väg startsnabbhet och förmåga att ta position mot risken för en tuff resa i spåren.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'lindesberg':{summary:"Lindesberg har ett 192 meter långt upplopp, nära rikssnittet. Här är det mindre motiverat att dra stora slutsatser av upploppslängden ensam.",angle:"Fokusera i stället på det förväntade tempot, vilka som kan köra i ledningen och om favoriten riskerar att bli fast.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'lycksele':{summary:"Lycksele har 200 meters upplopp men en smalare startbana än flera större arenor. Det kan påverka hur trångt det blir när fältet formerar sig.",angle:"Bedöm möjliga positioner tidigt, särskilt i voltstart. Utgå från faktiska loppresultat innan du antar en fördel för en viss volt.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'oviken':{summary:"Oviken är en liten 800-metersbana med bara 140 meter upplopp. Den korta slutsträckan ger hästar längst bak begränsat med tid att hinna fram.",angle:"Se vilka ekipage som kan vara med nära täten tidigt, och var uppmärksam på hästar som behöver en lång resa i ytterspåren.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'rättvik':{summary:"Rättvik har 187 meters upplopp och ingen vinklad startbilsvinge. Spetskampen avgörs därför utan den särskilda kompensation för ytterspår som en vinklad vinge kan ge.",angle:"När du bedömer spetsstriden i autostart bör du väga in både startspår och vilken häst som faktiskt är snabbast från början.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'solänget':{summary:"Solänget har 193 meters upplopp och ingen open stretch. Läget i sista sväng och möjligheten att få fri väg spelar större roll än ett par meters skillnad mot rikssnittet.",angle:"Särskilj hästar som kan göra jobbet utvändigt från dem som behöver en perfekt smygresa.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'umåker':{summary:"Umåker har 190 meters upplopp, nära rikssnittet. Startspår och loppets tempo ger sannolikt mer information än att upploppet skulle vara speciellt långt eller kort.",angle:"Utred vem som kan sitta i spets efter första sväng och vilka utvändiga ekipage som kan sätta press.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'vaggeryd':{summary:"Vaggeryd har en banlängd på 1 004 meter och 200 meters upplopp. Den lite avvikande ovalen gör att standarddistansernas startpunkter inte är identiska med tusenmetersbanornas.",angle:"Vid startspelsbedömning är exakt distans och startmetod viktigare än att bara jämföra samma startnummer mellan banor.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'visby':{summary:"Visby har 156 meters upplopp och en smal bana. Med kort slutraka blir det extra svårt att hinna fram från en position långt bak i fältet.",angle:"Prioritera att förstå den första positioneringen och vilka hästar som tål att gå framåt i god tid.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'årjäng':{summary:"Årjäng har 205 meters upplopp och smalare startyta än flera stora banor. Ett långt upplopp kan hjälpa avslutare, men vägen fram kan vara avgörande.",angle:"Studera om fältet kan bli uppdraget tidigt och vilka ekipage som riskerar att bli fast på innerspåret.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'},
 'örebro':{summary:"Örebro har 178 meters upplopp. I många lopp blir en gynnsam position när fältet lämnar sista sväng särskilt betydelsefull.",angle:"Väg in hur tidigt en häst kan komma ut i anfall. Lita inte enbart på snabb sista 500 om den behöver passera många.",source:'Banmått – svenska travbanor',url:'https://travstat.se/travbanor/'}
};
// Transparent arithmetic mean from the 33 Swedish tracks listed at travstat.se/travbanor.
// Tingsryd is 285 m according to its first-party Svenska Travsport page, not the
// conflicting 218 m figure in the secondary table. Equal weight per track, not per race.
const SWEDISH_TRACK_STRETCH_METERS=Object.freeze([
 114,227,200,200,207,200,182,177,178,170,203,160,190,207,157,192,200,
 177,140,205,187,175,200,193,285,190,200,156,180,105,205,178,218
]);
const SWEDISH_STRETCH_MEAN=Math.round(SWEDISH_TRACK_STRETCH_METERS.reduce((a,b)=>a+b,0)/SWEDISH_TRACK_STRETCH_METERS.length);
function trackBriefEscape(text){return esc(text==null?'':String(text))}
function trackFixedAnalysis(detail){
  const sourceName=String(detail.name||'').trim().toLocaleLowerCase('sv-SE');
  const shortName=sourceName.replace(/(?:travet|travbana|travbanan| hästsportarena)$/,'').trim();
  const trackNameAliases={
    'sundbyholm':'eskilstuna','eskilstuna sundbyholm':'eskilstuna',
    'bergsåkers':'bergsåker','gävletravet':'gävle',
    'åbytravet':'åby','kalmartravet':'kalmar','jägersro travbana':'jägersro',
    'mantorp hästsportarena':'mantorp'
  };
  const key=trackNameAliases[shortName]||shortName;
  // A Swedish national benchmark must never be shown as a Norwegian national average.
  const isSwedish=String(detail.countryCode||'').toUpperCase()==='SE'||(!detail.countryCode&&Boolean(TRACK_EDITORIAL[key]));
  const note=isSwedish?(TRACK_EDITORIAL[key]||null):null,p=detail.profile||{};
  const home=p.homeStretchM==null?null:Number(p.homeStretchM);
  const stretch=Number.isFinite(home)&&home>0?home:null;
  const w=p.width2140M??p.width1640M;
  const width=w!=null&&Number.isFinite(Number(w))&&Number(w)>0?Number(w):null;
  const open=p.openStretchLanes==null?null:Number(p.openStretchLanes);
  const facts=[];
  if(width!=null)facts.push(['Banbredd ('+(p.width2140M!=null?'2140':'1640')+' m)',width.toLocaleString('sv-SE')+' m']);
  if(open!=null)facts.push(['Open stretch',open>0?open+' spår':'Nej']);
  if(p.angledMobileWing!=null)facts.push(['Vinklad vinge',p.angledMobileWing?'Ja':'Nej']);
  const sections=[];
  if(note){
    sections.push(['Banans karaktär',note.summary]);
    sections.push(['Att tänka på i analysen',note.angle]);
  }else if(stretch!=null){
    const shape=!isSwedish?'Upploppet mäter '+stretch+' meter. Hur det påverkar loppet beror även på tempo, startmetod och positioner.'
      : stretch<SWEDISH_STRETCH_MEAN-10
      ? 'Det relativt korta upploppet gör ett bra läge ur sista sväng extra viktigt.'
      : stretch>SWEDISH_STRETCH_MEAN+15
      ? 'Det relativt långa upploppet ger hästar längre tid att avsluta, förutsatt att de får fritt spår.'
      : 'Upploppet ligger nära rikssnittet, så tempo och position väger ofta tyngre än just banlängden.';
    sections.push(['Loppbild',shape+(isSwedish?' Bedöm hur loppet kan köras, inte bara hästens tidigare placeringar.':'')]);
    if(open!=null&&open>0)sections.push(['Invändiga möjligheter','Banan har open stretch. Det gör rygg ledaren extra intressant när du bedömer tänkbar spetskörning.']);
    if(p.angledMobileWing)sections.push(['Autostart','Vinklad startbilsvinge kan påverka vilka ekipage som kommer iväg snabbast från ytterspåren.']);
  }else if(detail.profileFactsReady===false){
    sections.push(['Banfakta','Banans mått hämtas separat. När de är tillgängliga visar vi också en jämförelse mot svenska banor.']);
  }else{
    sections.push(['Underlag','Tillräckligt verifierade banmått saknas för att dra en specifik spelteknisk slutsats här.']);
  }
  if(note?.study)sections.push(['Publicerad spelstatistik',note.study]);
  const comparison=stretch==null||!isSwedish?''
    :'<div class="track-brief-comparison"><div class="track-brief-comparison-item"><small>Banans upplopp</small><strong>'+stretch+' m</strong></div><div class="track-brief-comparison-item"><small>Rikssnitt, 33 banor</small><strong>'+SWEDISH_STRETCH_MEAN+' m</strong></div><div class="track-brief-comparison-delta">'+(stretch===SWEDISH_STRETCH_MEAN?'I nivå med rikssnittet':Math.abs(stretch-SWEDISH_STRETCH_MEAN)+' m '+(stretch>SWEDISH_STRETCH_MEAN?'längre':'kortare'))+'</div></div>';
  const pills=facts.length?'<div class="track-brief-facts">'+facts.map(([label,value])=>'<span><small>'+trackBriefEscape(label)+'</small><strong>'+trackBriefEscape(value)+'</strong></span>').join('')+'</div>':'';
  const narrative=sections.map(([title,text])=>'<section class="track-brief-section"><h3>'+trackBriefEscape(title)+'</h3><p>'+trackBriefEscape(text)+'</p></section>').join('');
  const source=note?'<a target="_blank" rel="noopener noreferrer" href="'+note.url+'">'+trackBriefEscape(note.source)+'</a>':'';
  const sourceMean=isSwedish?'<a target="_blank" rel="noopener noreferrer" href="https://travstat.se/travbanor/">Banornas mått</a>':'';
  const studySource=note?.studyUrl?'<a target="_blank" rel="noopener noreferrer" href="'+note.studyUrl+'">ATG:s historiska analys</a>':'';
  const sources=[source,studySource,sourceMean].filter(Boolean).join(' · ');
  return '<article class="track-analysis-card track-brief">'
    +'<div class="track-brief-header"><h2>Spelteknisk bananalys</h2><p>Banans förutsättningar och vad de kan betyda för loppbilden.</p></div>'
    +comparison+pills
    +'<div class="track-brief-narrative">'+narrative+'</div>'
    +'<footer class="track-brief-source"><strong>Källor</strong><div>'+sources+'</div></footer>'
    +'</article>';
}

function trackAnalysisFiltersFor(detail){const key=trackFilterKey(detail.id);if(!state.trackAnalysisFilters[key])state.trackAnalysisFilters[key]={startMethod:'all',distanceGroup:'all'};return state.trackAnalysisFilters[key]}
function trackAnalysisDistanceOptions(detail){const standard=['1640','2140','2640','3140'];return [['all','Alla'],...standard.map(x=>[x,x+' m'])]}
function trackAnalysisControls(detail){const f=trackAnalysisFiltersFor(detail),key=trackFilterKey(detail.id),count=['startMethod','distanceGroup'].filter(name=>f[name]&&f[name]!=='all').length,open=Boolean(state.trackAnalysisFilterOpen[key]),methods=[['all','Alla'],['auto','Autostart'],['volt','Voltstart']],panel=open?'<div class="track-filter-stack track-analysis-filter-stack">'+trackFilterField('Startmetod',methods,f.startMethod,'data-track-analysis-method')+trackFilterField('Distans',trackAnalysisDistanceOptions(detail).filter(([value])=>value!=='all'),f.distanceGroup,'data-track-analysis-distance','Alla')+'<button type="button" class="track-filter-reset" id="trackAnalysisFilterReset">Återställ filter</button></div>':'';return '<div class="track-stats-toolbar"><div class="track-stats-control-row"><div></div><button type="button" class="track-stats-filter-toggle '+(count?'active':'')+'" id="trackAnalysisFilterToggle" aria-label="Filter" aria-expanded="'+(open?'true':'false')+'">'+TRACK_FILTER_ICON+(count?'<span class="track-stats-filter-count">'+count+'</span>':'')+'</button></div>'+panel+'</div>'}
function trackAnalysisPct(value){return value==null?'—':pct(value)}
function trackAnalysisPp(value){if(value==null)return '—';const n=Number(value);return (n>0?'+':'')+dec(n,1)+' pp'}
function trackAnalysisLaneTable(section){const rows=(section.rows||[]).filter(r=>Number(r.observations||0)>0).map(r=>'<tr><td>'+num(r.lane)+'</td><td>'+trackAnalysisPct(r.lead_rate)+'</td><td>'+trackAnalysisPct(r.top3_rate)+'</td><td><span class="track-analysis-delta">'+trackAnalysisPp(r.lead_delta_pp)+'</span></td><td>'+num(r.observations)+'</td></tr>').join('');return '<div class="track-analysis-subtitle">'+esc(section.label)+'</div><div class="card track-analysis-table-wrap"><table class="track-analysis-table"><thead><tr><th>Spår</th><th>Spets, 200 m</th><th>Topp 3, 200 m</th><th>Spets vs. snittet</th><th>Underlag</th></tr></thead><tbody>'+rows+'</tbody></table></div>'}
function trackAnalysisScenarioTable(data){const rows=(data.trip_scenario_500m_remaining?.rows||[]).filter(r=>Number(r.starts||0)>0).map(r=>'<tr><td>'+esc(r.scenario_label)+'<small>'+esc(r.measurement_label||'')+'</small></td><td>'+trackAnalysisPct(r.win_rate)+'</td><td>'+trackAnalysisPct(r.winner_share)+'</td><td>'+trackAnalysisPp(r.win_rate_delta_pp)+'</td><td>'+num(r.starts)+'</td></tr>').join('');return '<div class="card track-analysis-table-wrap"><table class="track-analysis-table"><thead><tr><th>Scenario</th><th>Seger %</th><th>Andel vinnare</th><th>Seger % vs. snittet</th><th>Underlag</th></tr></thead><tbody>'+rows+'</tbody></table></div>'}
function trackAnalysisEvidenceLine(data){const parts=[];parts.push('<span>'+num(data.selected_sample?.races||0)+' lopp</span>');if(data.coverage?.position_200m?.observation_coverage!=null)parts.push('<span>Spårdata 200 m '+trackAnalysisPct(data.coverage.position_200m.observation_coverage)+'</span>');if(data.coverage?.leader_500m_after_start?.winner_coverage!=null)parts.push('<span>Spets efter 500 m '+trackAnalysisPct(data.coverage.leader_500m_after_start.winner_coverage)+'</span>');if(data.coverage?.trip_scenario?.winner_scenario_coverage!=null)parts.push('<span>Positioner 500 m kvar '+trackAnalysisPct(data.coverage.trip_scenario.winner_scenario_coverage)+'</span>');const first=data.period?.first_race_date,last=data.period?.last_race_date;if(first&&last)parts.push('<span>'+esc(String(first).slice(0,4))+'–'+esc(String(last).slice(0,4))+'</span>');if(data.analysis_basis?.backoff_level&&data.analysis_basis.backoff_level!=='exact')parts.push('<span class="broadened">Breddat underlag: '+esc(data.analysis_basis.label)+' · '+num(data.analysis_basis.races)+' lopp</span>');else if(data.selected_sample?.sample_status==='limited')parts.push('<span>Begränsat underlag</span>');return '<div class="track-analysis-source"><b>Analysunderlag</b>'+parts.join('')+'</div>'}
function trackAnalysisBody(data){if(!data||typeof data!=='object')return '<div class="track-analysis-empty-state">Analysunderlaget saknas. Försök igen.</div>';const eligible=Number(data.coverage?.eligible?.official_races||0),positions=Number(data.coverage?.position_200m?.observations||0),scenariosCount=Number(data.coverage?.trip_scenario?.observations||0),early=Number(data.coverage?.leader_500m_after_start?.observations||0);const explanation=!eligible?'<div class="track-analysis-empty-state">Det finns ännu inga officiellt resultatförda lopp för det här urvalet. Ingen resultatstatistik kan beräknas.</div>':(!positions&&!scenariosCount&&!early?'<div class="track-analysis-empty-state">'+num(eligible)+' officiella lopp finns, men verifierade X-Labs-positioner och löpningsscenarier saknas för den här kombinationen. Därför visas inga beräknade procentsatser.</div>':'');const copy=(data.short_analysis||[]).length?'<ul>'+(data.short_analysis||[]).map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<ul><li>Det finns ännu inte tillräckligt underlag för en kort analys av den valda kombinationen.</li></ul>';const sections=(data.start_position_200m?.sections||[]).filter(s=>(s.observations||0)>0);const starts=sections.length?sections.map(trackAnalysisLaneTable).join(''):'<div class="track-analysis-empty-state">Ingen användbar 200 m-position finns för den valda kombinationen.</div>';const scenarios=(data.trip_scenario_500m_remaining?.rows||[]).some(r=>(r.starts||0)>0)?trackAnalysisScenarioTable(data):'<div class="track-analysis-empty-state">Inga klassificerade löpningsscenarier finns för den valda kombinationen.</div>';return explanation+'<div class="track-analysis-card"><div class="track-analysis-card-head">Kort analys</div><div class="track-analysis-copy">'+copy+'</div></div><section class="track-analysis-section"><h3 class="track-analysis-section-title">Start & första position</h3>'+starts+'</section><section class="track-analysis-section"><h3 class="track-analysis-section-title">Löpningsscenario & vinnarprofil</h3>'+scenarios+'</section>'+trackAnalysisEvidenceLine(data)}
function bindTrackAnalysisFilters(detail){const f=trackAnalysisFiltersFor(detail),key=trackFilterKey(detail.id);document.querySelectorAll('[data-track-analysis-method]').forEach(s=>s.onchange=()=>{f.startMethod=s.value;trackAnalysisView(detail)});document.querySelectorAll('[data-track-analysis-distance]').forEach(s=>s.onchange=()=>{f.distanceGroup=s.value;trackAnalysisView(detail)});const toggle=document.getElementById('trackAnalysisFilterToggle');if(toggle)toggle.onclick=()=>{state.trackAnalysisFilterOpen[key]=!state.trackAnalysisFilterOpen[key];trackAnalysisView(detail)};const reset=document.getElementById('trackAnalysisFilterReset');if(reset)reset.onclick=()=>{state.trackAnalysisFilters[key]={startMethod:'all',distanceGroup:'all'};trackAnalysisView(detail)}}
async function trackAnalysisView(detail){
  const requestId=++trackPanelRequest;
  const f=trackAnalysisFiltersFor(detail),requestMethod=f.startMethod,requestDistance=f.distanceGroup;
  replaceTrackTabBody(trackAnalysisControls(detail)+'<div id="trackAnalysisBody"><div class="card stat-filter-loading" role="status">Beräknar bananalys…</div></div>');
  bindTrackAnalysisFilters(detail);
  const q=new URLSearchParams({start_method:requestMethod,distance_group:requestDistance});
  try{
    const data=await trackApiWithTimeout('/tracks/'+encodeURIComponent(detail.id)+'/analysis?'+q.toString());
    const current=trackAnalysisFiltersFor(detail);
    if(requestId!==trackPanelRequest||state.trackDetail!==detail.id||state.trackTab!=='analysis'||current.startMethod!==requestMethod||current.distanceGroup!==requestDistance)return;
    const target=document.getElementById('trackAnalysisBody');
    if(target)target.innerHTML=trackAnalysisBody(data);
  }catch(error){
    if(requestId!==trackPanelRequest||state.trackDetail!==detail.id||state.trackTab!=='analysis')return;
    trackLoadingError('Bananalysen kunde inte hämtas. Försök igen.',()=>trackAnalysisView(detail));
  }
}
function trackLoadingError(message,onRetry){
  const host=document.getElementById('trackTabBody');
  if(!host)return;
  host.innerHTML='<div class="track-analysis-empty-state" role="alert">'+esc(message)+'</div><button type="button" class="segment-btn" id="retryTrackPanel">Försök igen</button>';
  document.getElementById('retryTrackPanel').onclick=onRetry;
}
function trackFilterKey(id){return String(id)}
function filtersForTrack(detail){const key=trackFilterKey(detail.id);if(!state.trackFilters[key]){const groups=detail.distanceGroups||[];state.trackFilters[key]={year:'all',startMethod:'all',raceScope:'all',distanceGroup:(groups.find(x=>x.key==='2140')||groups[0]||{key:'2140'}).key,stlClass:'all',raceType:'all'}}else{state.trackFilters[key].stlClass=state.trackFilters[key].stlClass||'all';state.trackFilters[key].raceType=state.trackFilters[key].raceType||'all';state.trackFilters[key].raceScope=state.trackFilters[key].raceScope||'all'}return state.trackFilters[key]}
function trackPeriodOptions(){const y=new Date().getFullYear();return [['all','All data'],[String(y),String(y)],[String(y-1),String(y-1)]]}
function trackSelect(options,active,attr,allLabel=null){const rows=allLabel?[['all',allLabel],...options]:options;return '<select class="track-select '+(active!=='all'?'active':'')+'" '+attr+'="1">'+rows.map(([value,label])=>'<option value="'+esc(value)+'" '+(String(value)===String(active)?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select>'}
function trackFilterCount(f){return ['startMethod','raceScope','distanceGroup','stlClass','raceType'].filter(key=>f[key]&&f[key]!=='all').length}
function trackFilterField(label,options,active,attr,allLabel=null){return '<div class="filter-block"><div class="filter-label">'+esc(label)+'</div>'+trackSelect(options,active,attr,allLabel)+'</div>'}
function trackLaneControls(detail){const f=filtersForTrack(detail),key=trackFilterKey(detail.id),groups=(detail.distanceGroups||[]).length?(detail.distanceGroups||[]).map(x=>[x.key,x.label]):[['1640','1640 m'],['2140','2140 m'],['2640','2640 m'],['3140','3140 m']],count=trackFilterCount(f),open=Boolean(state.trackFilterOpen[key]);const period='<label class="track-stats-period"><span>Tidsperiod</span><span class="track-stats-period-choice">'+trackSelect(trackPeriodOptions(),f.year,'data-track-year')+'<span class="track-stats-chevron" aria-hidden="true">⌄</span></span></label>';const panel=open?'<div class="track-filter-stack" data-canonical-track-class-filters="true">'+trackFilterField('Startmetod',[['all','Alla'],['auto','Autostart'],['volt','Voltstart']],f.startMethod,'data-track-method')+trackFilterField('Loppnivå',[['all','All data'],['high_prize','Högre prissumma'],['weekday','Vardagstrav']],f.raceScope,'data-track-race-scope')+trackFilterField('Distans',groups.length?groups:[[f.distanceGroup,f.distanceGroup]],f.distanceGroup,'data-track-distance')+trackFilterField('STL-klass',TRACK_STL_OPTIONS,f.stlClass,'data-track-stl-class','Alla STL-klasser')+trackFilterField('Lopptyp',TRACK_RACE_TYPE_OPTIONS,f.raceType,'data-track-race-type','Alla lopptyper')+'<button type="button" class="track-filter-reset" id="trackFilterReset">Återställ filter</button></div>':'';return '<div class="track-stats-toolbar"><div class="track-stats-control-row">'+period+'<button type="button" class="track-stats-filter-toggle '+(count?'active':'')+'" id="trackFilterToggle" aria-label="Detaljfilter" aria-expanded="'+(open?'true':'false')+'">'+TRACK_FILTER_ICON+(count?'<span class="track-stats-filter-count">'+count+'</span>':'')+'</button></div>'+panel+'</div>'}
async function trackLaneView(detail){
  const requestId=++trackPanelRequest;
  const f=filtersForTrack(detail);
  const requested={...f};
  replaceTrackTabBody(trackLaneControls(detail)+'<div id="trackLaneStats"><div class="card stat-filter-loading" role="status">Läser spårstatistik…</div></div>');
  bindTrackFilters(detail);
  const q=new URLSearchParams({year:requested.year,race_scope:requested.raceScope,start_method:requested.startMethod,distance_group:requested.distanceGroup});
  if(requested.stlClass!=='all')q.set('stl_class',requested.stlClass);
  if(requested.raceType!=='all')q.set('race_type',requested.raceType);
  try{
    const data=await trackApiWithTimeout('/tracks/'+encodeURIComponent(detail.id)+'/lane-stats?'+q.toString());
    if(requestId!==trackPanelRequest||state.trackDetail!==detail.id||state.trackTab!=='lanes')return;
    if(!data||!Array.isArray(data.rows))throw new Error('invalid_track_lane_response');
    const withResults=Number(data.totals?.resultStarts||0),totalStarts=Number(data.totals?.starts||0);
    const validRows=data.rows.filter(r=>Number(r.resultStarts||0)>0);
    const table=validRows.length?'<div class="card"><table class="track-lane-table"><thead><tr><th>Spår</th><th>Starter</th><th>Vinst %</th><th>Topp 3 %</th><th>Galopp %</th></tr></thead><tbody>'+validRows.map(r=>'<tr><td>'+num(r.lane)+'</td><td>'+num(r.starts)+'</td><td>'+pct(r.winRate)+'</td><td>'+pct(r.top3Rate)+'</td><td>'+pct(r.gallopRate)+'</td></tr>').join('')+'</tbody></table></div><div class="track-data-note">'+num(withResults)+' resultatsatta starter ligger bakom procentsatserna för den valda kombinationen.</div>':'<div class="track-analysis-empty-state">'+(totalStarts?num(totalStarts)+' registrerade starter finns, men inga officiella resultat för den valda kombinationen.':'Inga registrerade starter finns för den valda kombinationen.')+' Resultatprocent kan därför inte beräknas.</div>';
    const target=document.getElementById('trackLaneStats');if(target)target.innerHTML=table;
    bindTrackFilters(detail);
  }catch(error){
    if(requestId!==trackPanelRequest||state.trackDetail!==detail.id||state.trackTab!=='lanes')return;
    trackLoadingError('Spårstatistiken kunde inte hämtas. Försök igen.',()=>trackLaneView(detail));
  }
}
function bindTrackFilters(detail){const f=filtersForTrack(detail),key=trackFilterKey(detail.id);document.querySelectorAll('[data-track-year]').forEach(s=>s.onchange=()=>{f.year=s.value;trackLaneView(detail)});document.querySelectorAll('[data-track-method]').forEach(s=>s.onchange=()=>{f.startMethod=s.value;trackLaneView(detail)});document.querySelectorAll('[data-track-race-scope]').forEach(s=>s.onchange=()=>{f.raceScope=s.value;trackLaneView(detail)});document.querySelectorAll('[data-track-distance]').forEach(s=>s.onchange=()=>{f.distanceGroup=s.value;trackLaneView(detail)});document.querySelectorAll('[data-track-stl-class]').forEach(s=>s.onchange=()=>{f.stlClass=s.value;trackLaneView(detail)});document.querySelectorAll('[data-track-race-type]').forEach(s=>s.onchange=()=>{f.raceType=s.value;trackLaneView(detail)});const toggle=document.getElementById('trackFilterToggle');if(toggle)toggle.onclick=()=>{state.trackFilterOpen[key]=!state.trackFilterOpen[key];trackLaneView(detail)};const reset=document.getElementById('trackFilterReset');if(reset)reset.onclick=()=>{const groups=detail.distanceGroups||[];state.trackFilters[key]={year:f.year,startMethod:'all',raceScope:'all',distanceGroup:(groups.find(x=>x.key==='2140')||groups[0]||{key:'2140'}).key,stlClass:'all',raceType:'all'};trackLaneView(detail)}}
async function trackHomeView(detail){
  const requestId=++trackPanelRequest,key=trackFilterKey(detail.id),offset=Number(state.trackTrainerOffsets[key]||0);
  replaceTrackTabBody('<div class="card stat-filter-loading" role="status">Läser hemmatränare…</div>');
  try{
    const data=await trackApiWithTimeout('/tracks/'+encodeURIComponent(detail.id)+'/home-trainers?limit=20&offset='+offset);
    if(requestId!==trackPanelRequest||state.trackDetail!==detail.id||state.trackTab!=='home')return;
    if(!data||!Array.isArray(data.items)||!Number.isFinite(Number(data.limit))||Number(data.limit)<=0)throw new Error('invalid_track_trainer_response');
    if(data.total>0&&!data.items.length&&offset>0){
      const corrected=Math.max(0,Math.floor((data.total-1)/data.limit)*data.limit);if(corrected===offset)throw new Error('home_trainer_pagination_stalled');state.trackTrainerOffsets[key]=corrected;return trackHomeView(detail);
    }
    const rows=data.items.length?'<div class="card">'+data.items.map(x=>'<button class="track-home-row" data-home-trainer="'+esc(x.id)+'"><span><span class="track-home-name">'+esc(x.name)+'</span>'+(x.location?'<span class="track-home-meta">'+esc(x.location)+'</span>':'')+'</span><span class="track-home-open">Öppna ›</span></button>').join('')+'</div>'+trackPager(data,'homeTrainer'):empty('Inga hemmatränare hittades','Ingen verifierad aktuell hemmabanekoppling till denna bana finns ännu i den lagrade tränardatan.');
    replaceTrackTabBody(rows+'<div class="track-data-note">Hemmatränare baseras på den senaste verifierade officiella tränarobservationen. Saknad uppgift lämnas okänd.</div>');
    document.querySelectorAll('[data-home-trainer]').forEach(x=>x.onclick=()=>openDetail('trainers',x.dataset.homeTrainer));
    const prev=document.getElementById('homeTrainerprevPage'),next=document.getElementById('homeTrainernextPage');
    if(prev)prev.onclick=()=>{state.trackTrainerOffsets[key]=Math.max(0,data.offset-data.limit);trackHomeView(detail)};
    if(next)next.onclick=()=>{state.trackTrainerOffsets[key]=data.offset+data.limit;trackHomeView(detail)};
  }catch(error){
    if(requestId!==trackPanelRequest||state.trackDetail!==detail.id||state.trackTab!=='home')return;
    trackLoadingError('Hemmatränarna kunde inte hämtas. Försök igen.',()=>trackHomeView(detail));
  }
}
function replaceTrackTabBody(html){const host=document.getElementById('trackTabBody');if(host)host.innerHTML=html}
function bindTrackTabs(detail){document.querySelectorAll('[data-track-tab]').forEach(b=>b.onclick=()=>{trackPanelRequest++;state.trackTab=b.dataset.trackTab;renderTrackDetail(detail.id,detail)})}
function patchTrackHistory(id,tab){const current=history.state;if(!current||current.marker!=='kentaurai-nav-v1'||!current.view)return;history.replaceState({...current,view:{...current.view,page:'tracks',trackDetail:id||null,trackTab:tab||'overview'},signature:JSON.stringify({...current.view,page:'tracks',trackDetail:id||null,trackTab:tab||'overview'})},'')}
async function openTrackDetail(id){trackPanelRequest++;state.trackDetail=id;state.trackTab='overview';state.trackTrainerOffsets[trackFilterKey(id)]=0;return renderTrackDetail(id)}
async function trackApiWithTimeout(path){
  const controller=new AbortController();
  const timeoutId=setTimeout(()=>controller.abort(),15000);
  try{
    return await api(path,{signal:controller.signal});
  }catch(error){
    if(controller.signal.aborted)throw new Error('track_request_timeout');
    throw error;
  }finally{clearTimeout(timeoutId)}
}
function requestTrackDetail(id){return trackApiWithTimeout('/tracks/'+encodeURIComponent(id))}
function renderTrackOverview(detail){
  replaceTrackTabBody(trackOverview(detail));
  const retry=document.getElementById('retryTrackCoverage');
  if(retry)retry.onclick=()=>loadTrackCoverage(detail);
  const retryFacts=document.getElementById('retryTrackProfileFacts');
  if(retryFacts)retryFacts.onclick=()=>loadTrackProfileFacts(detail);
}
async function loadTrackProfileFacts(detail){
  if(detail.profileFactsReady!==false||detail.profileFactsLoading)return;
  detail.profileFactsLoading=true;detail.profileFactsError=false;
  const id=detail.id;
  if(state.trackDetail===id&&state.trackTab==='overview')renderTrackOverview(detail);
  try{
    const data=await trackApiWithTimeout('/tracks/'+encodeURIComponent(id)+'/profile-facts');
    if(!data||!data.profile||typeof data.profile!=='object')throw new Error('invalid_track_facts');
    detail.profile=data.profile;
    if(data.description)detail.description=data.description;
    detail.profileFactsReady=true;
    detail.profileFactsError=false;
  }catch(error){detail.profileFactsError=true}
  finally{
    detail.profileFactsLoading=false;
    if(state.trackDetail===id&&state.trackTab==='overview')renderTrackOverview(detail);
    if(state.trackDetail===id&&state.trackTab==='analysis')replaceTrackTabBody(trackFixedAnalysis(detail));
  }
}
async function loadTrackCoverage(detail){
  if(detail.coverageReady!==false || detail.coverageLoading)return;
  detail.coverageLoading=true;detail.coverageError=false;
  const id=detail.id;
  if(state.trackDetail===id&&state.trackTab==='overview')renderTrackOverview(detail);
  try{
    const data=await trackApiWithTimeout('/tracks/'+encodeURIComponent(id)+'/coverage');
    if(!data||!data.coverage||!Array.isArray(data.distanceGroups))throw new Error('invalid_track_coverage');
    detail.coverage=data.coverage;
    detail.distanceGroups=data.distanceGroups;
    detail.coverageReady=true;
    detail.coverageError=false;
  }catch(error){
    detail.coverageError=true;
  }finally{
    detail.coverageLoading=false;
    if(state.trackDetail===id&&state.trackTab==='overview')renderTrackOverview(detail);
  }
}
async function renderTrackDetail(id,cached=null){
  if(state.trackTab==='home')state.trackTab='overview';
  state.detail=null;state.gameDetail=null;state.gameSystemId=null;state.trackDetail=id;state.page='tracks';setNav('tracks');
  let detail=cached;
  if(!detail){
    app.innerHTML='<button class="back" id="backTracks">Banor</button><div class="card stat-filter-loading" role="status">Läser banprofil…</div>';
    document.getElementById('backTracks').onclick=()=>{state.trackDetail=null;renderTracks()};
    try {detail=await requestTrackDetail(id)}
    catch(error){
      if(state.trackDetail!==id)return;
      app.innerHTML='<button class="back" id="backTracks">Banor</button><div class="notice" role="alert">Banprofilen kunde inte hämtas. Kontrollera anslutningen och försök igen.</div><button type="button" class="segment-btn" id="retryTrackDetail">Försök igen</button>';
      document.getElementById('backTracks').onclick=()=>{state.trackDetail=null;renderTracks()};
      document.getElementById('retryTrackDetail').onclick=()=>renderTrackDetail(id);
      return;
    }
  }
  if(state.trackDetail!==id)return;const meta=[detail.city,trackCountry(detail.countryCode)].filter(Boolean).join(' · ');app.innerHTML='<button class="back" id="backTracks">'+TRACK_BACK_ICON+'<span>Banor</span></button><div class="detail-head"><div class="track-detail-icon">'+TRACK_ICON+'</div><div><div class="eyebrow">Bana</div><div class="detail-name">'+esc(detail.name)+'</div><div class="detail-meta">'+esc(meta)+'</div></div></div><div class="tabs">'+[['overview','Banprofil'],['analysis','Bananalys'],['lanes','Spårstatistik']].map(([key,label])=>'<button class="tab '+(state.trackTab===key?'active':'')+'" data-track-tab="'+key+'">'+label+'</button>').join('')+'</div><div id="trackTabBody"></div>';document.getElementById('backTracks').onclick=()=>{state.trackDetail=null;renderTracks()};bindTrackTabs(detail);patchTrackHistory(id,state.trackTab);if(state.trackTab==='overview')renderTrackOverview(detail);else if(state.trackTab==='analysis')replaceTrackTabBody(trackFixedAnalysis(detail));else if(state.trackTab==='lanes')await trackLaneView(detail);if(detail.profileFactsReady===false)void loadTrackProfileFacts(detail);if(state.trackTab==='overview'&&detail.coverageReady===false)void loadTrackCoverage(detail)}
const priorAlignedRenderStart=renderStart;renderStart=async function(){const view=history.state?.view;if(view?.page==='tracks'){state.trackTab=view.trackTab||'overview';if(view.trackDetail)return renderTrackDetail(view.trackDetail);return renderTracks()}return priorAlignedRenderStart()};
document.querySelectorAll('.nav-item:not([data-page="tracks"])').forEach(button=>{button.addEventListener('click',()=>{state.trackDetail=null})});
})();
</script>`;

export function renderAppPage() {
  return renderLocalizedAppPage()
    .replace('</head>', `${alignedCss}</head>`)
    .replace('</body>', `${alignedScript}</body>`);
}

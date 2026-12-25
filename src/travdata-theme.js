export const travdataThemeCss = `
<style id="travdata-brand-theme">
:root{
  color-scheme:light;
  --bg:#F5F7FC;--panel:#FFFFFF;--panel2:#EEF2FA;--surface:#FFFFFF;
  --line:#DCE2F0;--line-soft:#E8EDF7;--text:#0A0047;--muted:#545A75;--muted2:#6E7491;
  --accent:#1A8CFF;--accent-soft:#0070F3;--beige:#1A8CFF;--blue:#01019C;
  --green:#28784B;--red:#D92D20;--shadow:0 12px 32px rgba(10,0,71,.10);
  --travdata-title-size:28px;--travdata-subtitle-size:16px;
  --font-ui:Helvetica,Arial,sans-serif;--font-brand:Helvetica,Arial,sans-serif;--font-mono:Helvetica,Arial,sans-serif
}
html,body{background:#F5F7FC!important;color:#0A0047!important;font-family:Helvetica,Arial,sans-serif!important}
body{color-scheme:light}
button,input,select,textarea{font-family:Helvetica,Arial,sans-serif}
.login{background:#FFFFFF!important;border-color:#DCE2F0!important;box-shadow:0 20px 60px rgba(10,0,71,.08)!important}
.login input{background:#FFFFFF!important;color:#0A0047!important;border-color:#DCE2F0}
.login button{background:linear-gradient(135deg,#2C9BFF 0%,#1480F5 100%)!important;color:#FFFFFF!important}
.login .note{color:#545A75}
.metric,.p1-stat-value,.p1-finance-card strong,.p1-number,.table{font-variant-numeric:tabular-nums}
button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible,.p1-focus:focus-visible{outline-color:#1A8CFF!important}

/* One page-heading scale for Trend, statistics categories and the Spel views. */
.page-heading,.start-heading,.p1-page-head{margin-bottom:24px!important}
.page-heading h1,.start-heading h1,.p1-page-head h1{
  font-family:Helvetica,Arial,sans-serif!important;font-size:var(--travdata-title-size)!important;
  font-weight:700!important;line-height:1.2!important;letter-spacing:-.02em!important;
  margin:0!important;white-space:normal;overflow-wrap:normal
}
.page-heading p,.start-heading p,.p1-page-head p{
  font-family:Helvetica,Arial,sans-serif!important;font-size:var(--travdata-subtitle-size)!important;
  font-weight:400!important;line-height:1.4!important;margin:8px 0 0!important
}

/* Preserve the round artwork; only TRAVDATA becomes live Helvetica text. */
.brand{min-width:0}
.travdata-brand{--travdata-logo-size:30px;display:flex;align-items:center;gap:8px;white-space:nowrap}
.topbar .travdata-brand{gap:4px!important}
.travdata-brand,.travdata-brand img{background:transparent!important;border:0!important;outline:0!important;box-shadow:none!important;padding:0!important}
.travdata-brand img{display:block;flex:none;object-fit:contain}
.travdata-logo-mark{width:var(--travdata-logo-size);height:var(--travdata-logo-size)}
.travdata-wordmark{display:block;flex:none;height:var(--travdata-logo-size);font:italic 700 calc(var(--travdata-logo-size)*.7011)/var(--travdata-logo-size) Arial,Helvetica,sans-serif;letter-spacing:-.04em;white-space:nowrap}
.travdata-word-trav{color:#FFFFFF}.travdata-word-data{color:#F3F561}
.login .travdata-word-trav{color:#0A0047}.login .travdata-word-data{color:#01019C}
.login .travdata-brand{--travdata-logo-size:32px}
.brand-badge,.brand-icon,.brand-name{display:none!important}

.topbar,.bottom-nav{background:rgba(245,247,252,.97)!important;border-color:#DCE2F0!important}
.topbar{background:linear-gradient(90deg,#07003A 0%,#0A0047 45%,#12096E 100%)!important;border-color:#1D1466!important}
.topbar .search-shell{background:#150B5E!important;border-color:#2D2280!important}
.topbar .search{background:transparent!important;color:#FFFFFF!important;border-color:#2D2280!important}
.topbar .search::placeholder{color:#B8BCE0!important}
.topbar .search-prefix,.topbar .search-clear{color:#D8DCF2!important}
.topbar .search-divider{background:#352B8A!important}
.topbar #settingsButton{background:transparent!important;color:#2D2280!important;border-color:transparent!important}
.topbar #settingsButton.active{background:rgba(45,34,128,.35)!important;color:#4DA6FF!important}
.topbar{backdrop-filter:blur(18px)}
.bottom-nav{backdrop-filter:blur(18px)}
.main,.shell{color:#0A0047}
.search,.p1-button,.p1-select,.p1-input,.p1-textarea,.p1-filter,.segment-btn,.range-btn,.sort-btn,.system-btn,
.p1-leg-tab,.p1-horse,.p1-expand-btn,.p1-number,.p1-system-head,.pager-btn,.back,.logout,.settings-button,
.settings-file,.settings-secondary,.stat-pill,.entity-detail-scope,.entity-detail-field select,
.trainer-stats-filter select,.horse-stats-filter select,.driver-stats-filter select{
  background-color:#FFFFFF!important;border-color:#DCE2F0!important;color:#0A0047!important
}
.search::placeholder{color:#6E7491!important}
.p1-horse .p1-expand-btn{background:transparent!important;border:0!important;box-shadow:none!important;border-radius:0;padding:1px 0 0;display:flex;align-items:flex-start;justify-content:center;font-size:14px;line-height:1}
.p1-horse .p1-expand-btn .p1-expand-chevron{display:block;width:11px;height:7px;transition:transform .15s ease}
.p1-horse .p1-expand-btn[aria-expanded="true"] .p1-expand-chevron{transform:rotate(180deg)}
.search:focus,.p1-button:focus,.p1-input:focus,.p1-select:focus,.p1-textarea:focus{border-color:#1A8CFF!important}
.search-prefix,.search-clear,.logout,.back,.settings-button{color:#545A75!important}
.search-divider{background:#DCE2F0!important}
.search-results,.trend-sort-menu,.p1-modal,.settings-card,.settings-source-card,.settings-section,
.card,.p1-card,.p1-stat-card,.p1-detail-figure,.p1-result-leg,.entity-detail-special,
.trainer-special,.horse-special,.driver-special,.trainer-ranking-card,.horse-ranking-card,.driver-ranking-card,
.entity-detail-table-wrap,.trend-panel,.analysis-card,.data-section,.start-card,.external-evidence-section,
.external-interview-card,.learning-item,.p1-note-card,.p1-editor,.p1-preview,.p1-settings-row,
.entity-detail-score,.entity-detail-hero,.p1-performance .p1-card{
  background:#FFFFFF!important;border-color:#DCE2F0!important;box-shadow:0 5px 16px rgba(10,0,71,.04)
}
.trend-panel,.entity-detail-score{background:#FFFFFF!important}
.trend-panel-head,.trend-result-row,.trend-result-row:hover,.trainer-ranking-row:hover,.horse-ranking-row:hover,
.driver-ranking-row:hover,.entity-row:hover,.game-row:hover,.p1-round:hover,.p1-saved-round-head:hover,
.search-item:hover,.p1-system-head,.p1-horse-expanded,.p1-stat-card,.p1-number,.analysis-card,
.table th,.p1-history-table th,
.trend-category-tabs .segment-btn{
  background-color:#EEF2FA!important
}
.trend-category-tabs,.statistics-category-nav,.p1-spel-switcher{
  background:transparent!important;border:0!important;padding:0!important;box-shadow:none!important;color:#FFFFFF!important
}
.trend-category-tabs .segment-btn,.statistics-category-nav .statistics-category-btn,
.p1-spel-switcher .p1-filter{
  background:linear-gradient(180deg,#0E045A 0%,#08003E 100%)!important;border-color:rgba(255,255,255,.18)!important;color:#FFFFFF!important
}
.trend-category-tabs .segment-btn.active,.statistics-category-nav .statistics-category-btn.active,
.p1-spel-switcher .p1-filter.active{
  background:linear-gradient(135deg,#0E42C7 0%,#01019C 100%)!important;border-color:#01019C!important;color:#FFFFFF!important
}
.entity-detail-toolbar,.trend-scope-line{background:transparent!important;color:#0A0047!important}
.entity-detail-year select,.trend-period-select,
.entity-detail-filter-toggle,.trend-detail-trigger{background:transparent!important}
.trend-panel,.trend-panel-head,.trend-result-row,.entity-row,.game-row,.table th,.table td,
.entity-detail-table th,.entity-detail-table td,.p1-history-table th,.p1-history-table td,
.p1-run-row,.p1-systems,.p1-system-detail,.p1-horse-expanded,.p1-stat-card,
.p1-summary-grid,.facts,.p1-detail-figure,.p1-result-leg,.data-item,.structured-item{
  border-color:#DCE2F0!important
}
.search-results,.period-badge,.entity-detail-special-grid div,.trainer-special-metric,.horse-special-metric,
.driver-special-metric,.entity-detail-table-wrap,.p1-system,.p1-detail-figure,.p1-result-leg{
  border-color:#DCE2F0!important
}
.card,.p1-card,.settings-card,.settings-source-card,.entity-detail-special,.trainer-ranking-card,
.horse-ranking-card,.driver-ranking-card,.trainer-special,.horse-special,.driver-special,
.entity-detail-table-wrap,.p1-horse,.p1-system,.p1-note-card,.p1-editor,.analysis-card,
.trend-panel,.data-section,.start-card,.external-interview-card,.external-evidence-section{
  border-color:#DCE2F0!important
}

.page-heading h1,.start-heading h1,.p1-page-head h1,.detail-name,.metric,.score,.card-title,.section-title h2,
.entity-name,.game-title,.trend-panel-head h2,.trend-result-name,.p1-round-name,.p1-horse-name,
.p1-stat-value,.p1-finance-card strong,.p1-summary-item strong,.p1-detail-figure strong,
.p1-settings-row strong,.p1-run-row strong,.trainer-ranking-name,.horse-ranking-name,.driver-ranking-name,
.settings-card-head,.settings-card-body,.table td,.p1-history-table td,.entity-detail-table td,
.entity-detail-special h3,.trainer-special h2,.horse-special h2,.driver-special h2{color:#0A0047}
.muted,.metric-note,.page-heading p,.start-heading p,.filter-label,.filter-label,.p1-muted,.p1-small,
.p1-label,.p1-round-meta,.p1-horse-driver,.p1-horse-metric small,.p1-stat-label,.p1-stat-note,
.p1-settings-row small,.p1-run-row small,.p1-settings-row time,.p1-run-row time,
.entity-detail-label,.entity-detail-sub,.entity-detail-mini span,.entity-detail-mini small,
.entity-detail-strip span,.entity-detail-field label,.entity-detail-head span,.entity-detail-special p,
.table th,.entity-detail-table th,.trainer-ranking-note,.horse-ranking-note,.driver-ranking-note,
.trainer-ranking-empty,.horse-ranking-empty,.driver-ranking-empty{color:#545A75}
.eyebrow,.trend-panel-kicker,.trend-panel-period,.trend-type,.search-type,.link,.profile-horse-name,
.entity-detail-win,.entity-detail-year select,.entity-detail-filter-count,.trainer-stats-period select,
.horse-stats-period select,.driver-stats-period select,.trend-period-select,.trend-filter-count,
.trainer-stats-filter-count,.horse-stats-filter-count,.driver-stats-filter-count,.p1-kicker,
.p1-market,.p1-note-meta,.p1-note-dot,.p1-spike,.p1-horse-num{color:#0070F3!important}
.tabs{border-color:#DCE2F0!important}
.tab{color:#545A75!important}
.tab.active{color:#0A0047!important}
.tab.active:after{background:#1A8CFF!important}
.segment-btn.active,.range-btn.active,.sort-btn.active,.system-btn.active,.p1-filter.active,
.p1-leg-tab.active,.p1-number.selected,.stat-pill.active,.entity-detail-scope.active{
  background:linear-gradient(135deg,#2C9BFF 0%,#1480F5 100%)!important;border-color:#1A8CFF!important;color:#FFFFFF!important
}
.p1-leg-tab .p1-leg-track{color:#3F4562}
.p1-leg-tab.active strong,.p1-leg-tab.active span{color:#FFFFFF!important}
.p1-leg-tab.active .p1-leg-track{color:rgba(255,255,255,.95)!important}
.p1-leg-tab.active .p1-leg-pick{color:#F3F561!important}
.p1-leg-pick{color:#0070F3!important}
.p1-horse-selected{background:linear-gradient(180deg,#F4F9FF 0%,#E7F2FF 100%)!important;border-color:#1A8CFF!important;box-shadow:0 0 0 1px rgba(26,140,255,.20)!important}
.p1-horse-selected .p1-horse-num{background:linear-gradient(135deg,#2C9BFF 0%,#1480F5 100%)!important;color:#FFFFFF!important}
.p1-horse-headline-metric small,.p1-coupon-fig small{color:#545A75!important}
.p1-horse-headline-metric strong,.p1-coupon-fig strong{color:#0A0047!important}
.trend-win-value,.entity-detail-win,.trainer-ranking-value,.horse-ranking-value,.driver-ranking-value,.p1-horse-headline-metric.streck strong{color:#2699FF!important}
.p1-coupon-bar.has-picks{border-color:#1A8CFF!important}
.p1-button.primary,.settings-primary{background:linear-gradient(135deg,#2C9BFF 0%,#1480F5 100%)!important;border-color:#1A8CFF!important;color:#FFFFFF!important}
.p1-button:hover,.p1-filter:hover,.segment-btn:hover,.range-btn:hover,.sort-btn:hover,.system-btn:hover,
.pager-btn:hover,.settings-secondary:hover{border-color:#1A8CFF!important}
.nav-item{color:#545A75!important}
.nav-item:hover{color:#0A0047!important}
/* The top gear is the only icon intentionally recolored; bottom-nav icons are unchanged. */
.topbar #settingsButton svg{color:#2D2280!important}
.topbar #settingsButton.active svg{color:#4DA6FF!important}
.nav-item.active{color:#0070F3!important;background:rgba(26,140,255,.11)!important}
.trend-result-row,.entity-row,.game-row,.profile-horse-row,.trainer-ranking-row,.horse-ranking-row,.driver-ranking-row{
  color:#0A0047!important;border-color:#DCE2F0!important
}
.trend-result-row:hover,.entity-row:hover,.game-row:hover,.trainer-ranking-row:hover,.horse-ranking-row:hover,.driver-ranking-row:hover{background:#EEF2FA!important}
.avatar{background:#EEF2FA!important;border-color:#DCE2F0!important;color:#0070F3!important}
.p1-chip,.trip-chip,.learning-chip{background:#EEF2FA!important;border-color:#DCE2F0!important;color:#545A75!important}
.trend-metric-pill{background:#FFFFFF!important;border-color:#DCE2F0!important;color:#0A0047!important}
.p1-form,.p1-horse-info{color:#545A75}
.p1-horse-info .p1-info-label{color:#6E7491;font-weight:400}
.p1-horse-info .p1-info-value,.p1-horse-info .p1-shoe-symbol:not(.p1-equipment-changed){color:#0A0047;font-weight:500}
.p1-horse-info .p1-info-unit + .p1-info-unit::before{color:#A8B0C8}
.p1-horse .p1-money-conflict{color:#905100}
.p1-horse .p1-equipment-changed{color:#B32635}
.p1-horse .p1-horse-headline-metric.streck strong{color:#0067C7!important}
.p1-game,.p1-filter.active[data-p1-filter="V75"]{background:linear-gradient(180deg,#026CC5 0%,#0E4899 100%)!important;border-color:#0E4899!important;color:#FFFFFF!important}
.synthetic-preview-badge{background:#EDF5FF!important;border-color:#1A8CFF!important;color:#0070F3!important;box-shadow:0 2px 8px rgba(10,0,71,.08)!important}
.p1-chip.demo{background:#EDF5FF!important;border-color:#1A8CFF!important;color:#0070F3!important}
.p1-game.v86,.p1-filter.active[data-p1-filter="V86"]{background:linear-gradient(180deg,#933A8F 0%,#7A2B7D 100%)!important;border-color:#7A2B7D!important;color:#FFFFFF!important}
.p1-game.gs75,.p1-filter.active[data-p1-filter="GS75"]{background:linear-gradient(180deg,#037958 0%,#15614E 100%)!important;border-color:#15614E!important;color:#FFFFFF!important}
[data-p1-game-theme="V75"] .p1-leg-tab.active,[data-p1-game-theme="V75"] .p1-coupon-bar .p1-button.primary,[data-p1-game-theme="V75"] .p1-horse-selected .p1-horse-num{background:linear-gradient(180deg,#026CC5 0%,#0E4899 100%)!important;border-color:#0E4899!important;color:#FFFFFF!important}
[data-p1-game-theme="V75"] .p1-leg-pick{color:#0E4899!important}
[data-p1-game-theme="V75"] .p1-leg-tab.active .p1-leg-pick{color:#F3F561!important}
[data-p1-game-theme="V75"] .p1-coupon-bar.has-picks{border-color:#026CC5!important}
[data-p1-game-theme="V75"] .p1-coupon-bar .p1-chip.demo{background:#EDF5FF!important;border-color:#026CC5!important;color:#0E4899!important}
[data-p1-game-theme="V75"] .p1-horse-selected{background:linear-gradient(180deg,#F3F8FF 0%,#E5F0FF 100%)!important;border-color:#026CC5!important;box-shadow:0 0 0 1px rgba(2,108,197,.18)!important}
[data-p1-game-theme="V86"] .p1-leg-tab.active,[data-p1-game-theme="V86"] .p1-coupon-bar .p1-button.primary,[data-p1-game-theme="V86"] .p1-horse-selected .p1-horse-num{background:linear-gradient(180deg,#933A8F 0%,#7A2B7D 100%)!important;border-color:#7A2B7D!important;color:#FFFFFF!important}
[data-p1-game-theme="V86"] .p1-leg-pick{color:#7A2B7D!important}
[data-p1-game-theme="V86"] .p1-leg-tab.active .p1-leg-pick{color:#F3F561!important}
[data-p1-game-theme="V86"] .p1-coupon-bar.has-picks{border-color:#933A8F!important}
[data-p1-game-theme="V86"] .p1-coupon-bar .p1-chip.demo{background:#FAF0FA!important;border-color:#933A8F!important;color:#7A2B7D!important}
[data-p1-game-theme="V86"] .p1-horse-selected{background:linear-gradient(180deg,#FCF4FC 0%,#F5E3F5 100%)!important;border-color:#933A8F!important;box-shadow:0 0 0 1px rgba(147,58,143,.18)!important}
[data-p1-game-theme="GS75"] .p1-leg-tab.active,[data-p1-game-theme="GS75"] .p1-coupon-bar .p1-button.primary,[data-p1-game-theme="GS75"] .p1-horse-selected .p1-horse-num{background:linear-gradient(180deg,#037958 0%,#15614E 100%)!important;border-color:#15614E!important;color:#FFFFFF!important}
[data-p1-game-theme="GS75"] .p1-leg-pick{color:#15614E!important}
[data-p1-game-theme="GS75"] .p1-leg-tab.active .p1-leg-pick{color:#F3F561!important}
[data-p1-game-theme="GS75"] .p1-coupon-bar.has-picks{border-color:#037958!important}
[data-p1-game-theme="GS75"] .p1-coupon-bar .p1-chip.demo{background:#EDF8F4!important;border-color:#037958!important;color:#15614E!important}
[data-p1-game-theme="GS75"] .p1-horse-selected{background:linear-gradient(180deg,#F2FBF7 0%,#E2F4EC 100%)!important;border-color:#037958!important;box-shadow:0 0 0 1px rgba(3,121,88,.18)!important}
.p1-horse-top,[data-p1-game-theme="V75"] .p1-horse-top{background:linear-gradient(180deg,#026CC5 0%,#0E4899 100%)!important;color:#FFFFFF!important}
[data-p1-game-theme="V86"] .p1-horse-top{background:linear-gradient(180deg,#933A8F 0%,#7A2B7D 100%)!important;color:#FFFFFF!important}
[data-p1-game-theme="GS75"] .p1-horse-top{background:linear-gradient(180deg,#037958 0%,#15614E 100%)!important;color:#FFFFFF!important}
.p1-horse-top .p1-horse-num,.p1-horse-top .p1-horse-name,.p1-horse-top .p1-note-dot,
.p1-horse-top .p1-horse-headline-metric strong,.p1-horse .p1-horse-top .p1-horse-headline-metric.streck strong,
.p1-horse .p1-horse-top .p1-expand-btn{color:#FFFFFF!important}
.p1-horse-top .p1-horse-meta,.p1-horse-top .p1-horse-headline-metric small{color:rgba(255,255,255,.84)!important}
.p1-horse-selected .p1-horse-top .p1-horse-num,[data-p1-game-theme="V75"] .p1-horse-selected .p1-horse-top .p1-horse-num{background:#FFFFFF!important;color:#0E4899!important}
[data-p1-game-theme="V86"] .p1-horse-selected .p1-horse-top .p1-horse-num{background:#FFFFFF!important;color:#7A2B7D!important}
[data-p1-game-theme="GS75"] .p1-horse-selected .p1-horse-top .p1-horse-num{background:#FFFFFF!important;color:#15614E!important}
.p1-horse-scratched .p1-horse-top .p1-horse-name{color:rgba(255,255,255,.72)!important;text-decoration:line-through}
.p1-horse-stats .p1-horse-metric{border-left-color:#DCE2F0!important}
.p1-notice,.notice{background:#EEF2FA!important;border-color:#CBD4E8!important;color:#2E3454!important}
.p1-error,.error,.settings-result.error{background:#FFF1F1!important;border-color:#D92D20!important;color:#A30A12!important}
.settings-result.success,.p1-settings-state{background:#EDF7F0!important;border-color:#B8D8C2!important;color:#28784B!important}
.p1-settings-state.error{background:#FFF1F1!important;border-color:#D92D20!important;color:#A30A12!important}
.score.good,.outcome-good,.p1-result-win,.p1-positive,.p1-result-winner{color:#28784B!important}
.score.bad,.outcome-bad,.p1-result-dq,.p1-negative,.p1-result-missed{color:#C51C25!important}
.p1-gallop{color:#B86608!important}
.p1-result-pending,.p1-neutral,.outcome-neutral{color:#545A75!important}
.p1-mini-track,.mini-track{background:#DCE2F0!important}
.mini-fill{background:#1A8CFF!important}
.skeleton,.p1-loading-line,.entity-detail-bootstrap-skeleton,.entity-detail-loading,.trend-loading{
  background:linear-gradient(90deg,#EDF1F9,#E1E7F4,#EDF1F9)!important;background-size:200% 100%!important
}
.p1-modal-backdrop,.p1-export-confirm::backdrop{background:rgba(10,0,71,.36)!important}
.settings-code,.json-block{background:#EEF2FA!important;border-color:#DCE2F0!important;color:#2E3454!important}
.settings-alert-badge{border-color:#F5F7FC!important}
.p1-synthetic-banner{color:#0070F3!important}
.empty,.trend-empty,.trend-no-data,.entity-detail-empty{color:#545A75}
.empty strong,.trend-empty h3,.trend-no-data strong{color:#0A0047}
/* Settings Drift/Data visual alignment: preserve all v079 sections, metrics and interaction. */
.settings-primary-tabs{background:transparent!important;border:0!important;padding:0!important;box-shadow:none!important;color:#FFFFFF!important}
.settings-primary-tab{font-family:var(--font-ui)!important;background:linear-gradient(180deg,#0E045A 0%,#08003E 100%)!important;border-color:rgba(255,255,255,.18)!important;color:#FFFFFF!important}
.settings-primary-tab:hover{background:linear-gradient(180deg,#12076B 0%,#0A0047 100%)!important;color:#FFFFFF!important}
.settings-primary-tab.active,.settings-primary-tab.active:hover{background:linear-gradient(135deg,#0E42C7 0%,#01019C 100%)!important;border-color:#01019C!important;color:#FFFFFF!important}
.settings-drift-summary{background:#DCE2F0!important;border-color:#DCE2F0!important}
.settings-drift-summary-cell{background:#FFFFFF!important;color:#0A0047!important}
.settings-drift-summary-label,.settings-automation-meta,.settings-drift-note,
.settings-usage-period span,.settings-usage-rule,.settings-drift-source-desc,
.settings-drift-source-stat span,.settings-drift-activity-meta,
.settings-drift-activity-chevron,.settings-drift-activity-metric span,
.settings-drift-activity-estimate-note,.settings-drift-activity-unavailable{color:#545A75!important}
.settings-drift-summary-value,.settings-automation-title,.settings-usage-name,.settings-usage-cost,
.settings-usage-value,.settings-drift-source-title,.settings-drift-activity-title,
.settings-drift-activity-metric strong,.settings-cost-name,.settings-cost-value strong{color:#0A0047!important}
.settings-drift-summary-value.good,.settings-switch-label,.settings-usage-percent.ok,
.settings-drift-source-status,.settings-drift-activity-status{color:#28784B!important}
.settings-drift-summary-value.bad,.settings-usage-percent.danger,.settings-drift-source-status.error,
.settings-drift-activity-status.error,.settings-cost-stop{color:#C51C25!important}
.settings-usage-percent.warning{color:#B86608!important}
.settings-automation-dot,.settings-usage-progress-fill.ok{background:#28784B!important}
.settings-automation-dot.paused{background:#6E7491!important}
.settings-switch{background:#28784B!important}
.settings-switch.off{background:#C5CCE0!important}
.settings-switch:before{background:#FFFFFF!important}
.settings-switch-label.off{color:#545A75!important}
.settings-drift-note,.settings-usage-row,.settings-drift-source,
.settings-drift-activity-metric,.settings-cost-row{background:#FFFFFF!important;border-color:#DCE2F0!important}
.settings-usage-progress{background:#E8EDF7!important}
.settings-usage-progress-fill.warning{background:#B86608!important}
.settings-usage-progress-fill.danger{background:#C51C25!important}
.settings-usage-unavailable{border-color:#DCE2F0!important;color:#545A75!important}
.settings-usage-period,.settings-drift-source-stat,.settings-drift-activity-row{border-color:#DCE2F0!important}
.settings-query-code{color:#2E3454!important}
@media(max-width:767px){
 :root{--travdata-title-size:24px;--travdata-subtitle-size:14px}
}
@media(max-width:760px){
 .travdata-brand{--travdata-logo-size:29px;gap:6px}
}
@media(max-width:430px){
 .travdata-brand{--travdata-logo-size:28px}
}
</style>`;

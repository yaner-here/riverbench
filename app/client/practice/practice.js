import {cards,deck,grid,handClass,parseRange} from '/poker.js';
const PRACTICE_STATS_CSS=`
.rw-p-layout[data-practice-view=stats]{grid-template-columns:minmax(0,1fr);gap:8px}
.rw-p-layout[data-practice-view=stats]>.rw-p-sidebar{display:flex;flex-wrap:wrap;padding:8px;gap:5px}
.rw-p-layout[data-practice-view=stats]>.rw-p-body{background:transparent;border:0;padding:0 2px;min-height:200px}
.rw-p-layout[data-practice-view=stats]>.rw-p-body>.rw-p-kicker{display:none}
@media(min-width:991px){#practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=stats]){position:relative;padding-top:8px}#practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=stats])>#practiceTools{position:absolute;inset:7px 0 auto auto;margin:0;z-index:1}}
.rw-p-stats-head{display:grid;gap:4px}.rw-p-stats-head h2{min-height:32px}
.rw-p-stats-head h2{margin:0}.rw-p-stats-head .rw-p-row{margin:0;align-items:end}
.rw-p-stats-head label{min-width:0}.rw-p-stats-dates{display:flex;flex-wrap:wrap;gap:8px;min-width:0}
.rw-p-stats-dates[hidden]{display:none}.rw-p-stats-dates input{display:block;margin:0;max-width:100%;color-scheme:dark}
.rw-p-stats-drilldown{min-height:44px}.rw-p-stats-data{width:100%;max-width:100%}.rw-p-stats-data:focus-visible{outline:2px solid #87cda4;outline-offset:2px}
.rw-p-stats-scroll-note{display:none}
.rw-p-stats-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:10px 0}
.rw-p-stats-metric{background:#263735;border:1px solid var(--edge,#354344);border-radius:7px;padding:9px;min-width:0;overflow-wrap:anywhere}
.rw-p-stats-metric strong{display:block;font-size:18px;margin:4px 0}.rw-p-stats-metric p{margin:0;font-size:12px}
.rw-p-stats-summary{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.2fr);gap:8px}
.rw-p-stats-summary>section{min-width:0;padding:10px;border:1px solid var(--edge,#354344);border-radius:8px}
.rw-p-stats-summary h3{margin:0 0 4px}
.rw-p-stats-empty,.rw-p-session-empty{min-height:200px;display:grid;align-content:center;justify-items:center;gap:6px;text-align:center;padding:12px;border:1px dashed var(--edge,#354344);border-radius:8px}.rw-p-stats-empty :is(h3,p),.rw-p-session-empty :is(h3,p){margin:0}.rw-p-empty-next{min-height:44px;max-width:100%;white-space:normal}
.rw-p-stats-bar{display:inline-block;vertical-align:middle;height:7px;margin-left:4px;background:#87cda4;border-radius:3px;width:80px;max-width:35%;accent-color:#87cda4}
@media(max-width:820px){.rw-p-stats-summary{grid-template-columns:minmax(0,1fr)}}
@media(max-width:570px){.rw-p-layout[data-practice-view=stats]>.rw-p-body{padding:9px}.rw-p-stats-head .rw-p-row,.rw-p-stats-dates{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%}.rw-p-stats-dates{grid-column:1/-1}.rw-p-stats-head :is(select,input,button){box-sizing:border-box;width:100%;min-width:0;min-height:44px;font-size:16px}.rw-p-stats-scroll-note{display:block}.rw-p-layout[data-practice-view=stats]>.rw-p-sidebar button{white-space:normal;overflow-wrap:anywhere}}
`;
export const PRACTICE_CSS=`
${PRACTICE_STATS_CSS}
.rw-p-layout{display:grid;grid-template-columns:210px minmax(0,1fr);gap:14px}.rw-p-sidebar,.rw-p-body{background:var(--panel,#1c2426);border:1px solid var(--edge,#354344);border-radius:12px;padding:18px;min-width:0}.rw-p-sidebar{display:grid;gap:8px;align-content:start}.rw-p-sidebar button,.rw-p-row button{white-space:nowrap}.rw-p-sidebar button{text-align:left}.rw-p-sidebar button[aria-pressed=true],.rw-p-row button.active{outline:1px solid #87cda4;background:#274237;color:#cef0d9}.rw-p-kicker{color:#9cd0b6;font-size:11px;font-weight:700;letter-spacing:.12em}.rw-p-body h2{margin:6px 0 10px}.rw-p-note{font-size:13px;color:var(--mute,#abbdbc)}.rw-p-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}.rw-p-row label{font-size:12px}.rw-p-row label select{margin:0;display:block}.rw-p-warning{color:#ffd495}.rw-p-table{display:grid;place-items:center;gap:12px;min-height:255px;max-width:760px;margin:12px auto;background:radial-gradient(ellipse,#335c48,#18392f);border:7px solid #243a37;border-radius:30% / 24%;padding:22px 12px;text-align:center;box-shadow:inset 0 0 0 2px #6c948346}.rw-p-board{display:flex;justify-content:center;gap:6px;flex-wrap:wrap}.rw-p-card{padding:4px;display:inline-grid;place-items:center;background:#303434;color:#e0e4e1;font-weight:800;font-size:16px;border-radius:5px;min-width:34px;min-height:42px}.rw-p-card.back{color:#aaa;background:#222}.rw-p-player{font-size:13px;font-weight:700;color:#e2f5e6}.rw-p-fact{font-size:12px;border-radius:6px;padding:4px 7px;background:#263735;color:#cbe4cf}.rw-p-summary{font-size:14px;border:1px solid #405d53;border-radius:8px;padding:9px 11px;margin:12px 0}.rw-p-grid{display:grid;grid-template-columns:repeat(13,minmax(0,1fr));gap:2px}.rw-p-grid button{padding:0;min-height:24px;aspect-ratio:1.4;font:700 clamp(8px,1vw,12px)/1 system-ui;border-radius:4px;text-align:center}.rw-p-grid button.rw-edited{box-shadow:inset 0 0 0 1px #deeaac}.rw-p-data{overflow:auto;max-height:420px}.rw-p-data table{width:100%;border-collapse:collapse;font-size:12px}.rw-p-data td,.rw-p-data th{border-bottom:1px solid var(--edge,#334544);padding:7px;text-align:left;white-space:nowrap}.rw-p-body button.rw-cta{background:#b0e88d;color:#17342a;font-weight:800}.rw-p-panel{border-top:1px solid var(--edge,#334544);padding-top:9px;margin-top:10px}@media(max-width:820px){.rw-p-layout{grid-template-columns:minmax(0,1fr)}.rw-p-sidebar{display:flex;flex-wrap:wrap}.rw-p-sidebar>.rw-p-kicker{flex-basis:100%}.rw-p-body{padding:10px}}
/* Practice Play (separate from the global Play and the Trainer). */
.rw-p-layout[data-practice-view=play]{display:block}
.rw-p-layout[data-practice-view=play]>.rw-p-sidebar,.rw-p-layout[data-practice-view=play]>.rw-p-body>.rw-p-kicker{display:none}
.rw-p-layout[data-practice-view=play]>.rw-p-body{padding:0 9px 14px;border:0;background:none}
.rw-p-play{position:relative;isolation:isolate;min-width:0}
.rw-p-play-hero{height:426px;display:flex;align-items:flex-start;justify-content:flex-start;flex-direction:column;position:relative;padding-top:188px}
.rw-p-play-hero h1{font-size:clamp(32px,4.1vw,42px);margin:0;line-height:1.04}
.rw-p-play-hero p{margin:12px 0 0;max-width:25rem;line-height:1.55}
.rw-p-play-art{position:absolute;z-index:-1;top:62px;right:9%;width:min(546px,48%);height:504px;overflow:hidden;display:grid;place-items:center;pointer-events:none;opacity:.7;background:radial-gradient(ellipse at center,#213923 0%,#20322700 70%)}
.rw-p-play-art span{width:92%;height:43%;border:2px solid #537455;border-radius:47%;transform:rotate(-22deg);background:radial-gradient(ellipse,#2c563d,#14291f);box-shadow:0 10px 0 2px #101b17,0 18px 36px #101612}
.rw-p-play-art .rw-p-board{position:absolute;transform:rotate(-22deg);margin-top:-25px;opacity:.95}
.rw-p-play-cards,.rw-p-play-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.rw-p-play-card{display:grid;grid-template-columns:42px minmax(0,1fr) auto;align-items:center;gap:10px;min-height:89px;padding:12px;background:rgba(30,30,30,.7);border:1px solid var(--edge,#354344);border-radius:8px;color:inherit;text-decoration:none;overflow-wrap:anywhere}
.rw-p-play-card :is(strong,small){display:block}.rw-p-play-card small{margin-top:6px;color:var(--mute,#abbdbc);font-size:12px}
.rw-p-play-card:hover{border-color:#6d8f76}.rw-p-play-card:focus-visible{outline:2px solid #87cda4;outline-offset:2px}
.rw-p-play-icon{display:grid;place-items:center;width:38px;height:38px;border-radius:8px;background:#293f35;color:#b3e6ae;font-size:21px}
.rw-p-play-results{min-height:179px;margin-top:17px;padding:13px 18px;border:1px solid var(--edge,#354344);border-radius:8px;background:var(--panel,#1c2426);min-width:0}
.rw-p-play-results h2{font-size:16px;margin:0 0 9px}.rw-p-play-results p{margin:8px 0 0}
.rw-p-play-metrics{grid-template-columns:repeat(6,minmax(0,1fr));font-size:12px;overflow-wrap:anywhere}
.rw-p-play-metric{min-width:0;display:grid;align-content:start;gap:5px}
.rw-p-play-metric strong{font-size:19px}.rw-p-play-metric progress{width:100%;height:6px;accent-color:#87cda4}
@media(min-width:1100px){.rw-p-layout[data-practice-view=play]>.rw-p-body{padding-inline:11px 26px}}
@media(max-width:840px){
  .rw-p-play-hero{height:270px;padding-top:24px;justify-content:center}
  .rw-p-play-art{top:8px;right:0;height:260px;opacity:.32}
  .rw-p-play-results{min-height:0}
  .rw-p-play-cards,.rw-p-play-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}
}
@media(max-width:510px){
  .rw-p-play-hero{height:183px;padding-top:0}
  .rw-p-play-art{display:none}
  .rw-p-play-cards{grid-template-columns:minmax(0,1fr);gap:8px}
  .rw-p-play-card{min-height:70px}
  .rw-p-play-results{padding:12px}
}
/* Practice Hands: the filtered list remains mounted while the replay changes. */
.rw-p-layout[data-practice-view=hands]{grid-template-columns:minmax(0,1fr);gap:8px}
.rw-p-layout[data-practice-view=hands]>.rw-p-sidebar{display:flex;flex-wrap:wrap;padding:8px;gap:5px}
.rw-p-layout[data-practice-view=hands]>.rw-p-sidebar button{white-space:normal}
.rw-p-layout[data-practice-view=hands]>.rw-p-body{padding:8px;background:transparent;border:0}
.rw-p-layout[data-practice-view=hands]>.rw-p-body>.rw-p-kicker{display:none}
.rw-p-hands-heading h2{margin:0;min-height:32px}
.rw-p-hands-filters{align-items:end;margin:6px 0}
.rw-p-hands-filters label{min-width:0;max-width:100%}
.rw-p-hands-filters input,.rw-p-hands-filters select{display:block;min-width:0;max-width:100%;margin:2px 0 0}
@media(min-width:991px){
  #practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=hands]){position:relative;padding-top:8px}
  #practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=hands])>#practiceTools{position:absolute;inset:7px 0 auto auto;margin:0;z-index:1}
  .rw-p-layout[data-practice-view=hands]>.rw-p-body{padding:6px 2px 8px}
  .rw-p-hands-heading h2{margin-right:330px}
}
.rw-p-hands-work{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(300px,1fr);gap:10px;align-items:start}
.rw-p-hands-work>section,.rw-p-hands-work>aside{padding:10px;min-width:0;background:var(--panel,#1c2426);border:1px solid var(--edge,#354344);border-radius:8px}
.rw-p-hands-work :is(h3,p){margin-top:0}
.rw-p-hands-work .rw-p-panel{margin:0;padding:0;border:0}
.rw-p-hands-work .rw-p-table{min-height:205px}
.rw-p-hands-work [aria-pressed=true]{background:#274237;color:#cef0d9}
.rw-p-hands-pagination{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 7px}
.rw-p-hands-list .rw-p-data{scrollbar-gutter:stable}
.rw-p-hands-list .rw-p-data:focus-visible{outline:2px solid #87cda4;outline-offset:-2px}
.rw-p-hands-empty{min-height:200px;display:grid;align-content:center;justify-items:start;padding:10px}
.rw-p-hands-details-title,.rw-p-hands-list button{scroll-margin-top:94px}
.rw-p-hands-details-title:focus-visible{outline:2px solid #87cda4;outline-offset:3px}
.rw-p-decision-source{margin:10px 0;border:1px solid var(--edge,#354344);border-radius:8px;padding:0 10px;min-width:0;overflow-wrap:anywhere}
.rw-p-decision-source summary{display:list-item;align-content:center;min-height:44px;padding:8px 0;cursor:pointer;font-weight:700}
.rw-p-decision-source summary:focus-visible{outline:2px solid #87cda4;outline-offset:1px}
.rw-p-decision-source dl{margin:0 0 10px;display:grid;grid-template-columns:minmax(90px,1fr) minmax(0,3fr);gap:6px 12px;font-size:13px}
.rw-p-decision-source dt{color:var(--mute,#abbdbc)}.rw-p-decision-source dd{margin:0;min-width:0}
.rw-p-decision-source h4{margin:10px 0 6px}
.rw-p-hands-work button,.rw-p-hands-work h3{overflow-wrap:anywhere;white-space:normal}
@media(max-width:850px){.rw-p-hands-work{grid-template-columns:minmax(0,1fr)}}
.rw-p-hands-column-label{display:none}
@media(max-width:570px){
  .rw-p-hands-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .rw-p-hands-filters label:first-child{grid-column:1/-1}
  .rw-p-hands-filters :is(input,select){min-height:44px;width:100%;font-size:16px}
  .rw-p-hands-work button,.rw-p-hands-heading~button{min-height:44px}
  .rw-p-hands-list .rw-p-data{max-height:none;overflow:visible;scrollbar-gutter:auto}
  /* Keep the same table/controls for both layouts and keep column headings in the accessibility tree. */
  .rw-p-hands-list table,.rw-p-hands-list tbody{display:block}
  .rw-p-hands-list thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .rw-p-hands-list tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:10px 0;border-top:1px solid var(--edge,#354344)}
  .rw-p-hands-list td{display:block;min-width:0;border:0;padding:0;white-space:normal;overflow-wrap:anywhere}
  .rw-p-hands-list td:nth-child(4),.rw-p-hands-list td:last-child{grid-column:1/-1}
  .rw-p-hands-column-label{display:block;color:var(--muted,#abbdbc);margin-bottom:3px}
  .rw-p-hands-list td:last-child button{width:100%}
  .rw-p-hands-work .rw-p-row{align-items:stretch}
  .rw-p-hands-work aside .rw-p-row button{flex:1 1 118px;min-width:0}
  .rw-p-hands-work aside .rw-p-data :is(td,th){white-space:normal;overflow-wrap:anywhere}
}
/* Trainer layout uses a drill shelf and a centered setup card. Saved Hands
   keeps its existing replay felt and other Practice views keep their layout. */
.rw-p-layout[data-practice-view=drill]{grid-template-columns:287px minmax(0,1fr);gap:7px;align-items:start}
.rw-p-layout[data-practice-view=drill]>.rw-p-sidebar{grid-area:1/1}
.rw-p-layout[data-practice-view=drill]>.rw-p-body{grid-area:1/2}
.rw-p-layout[data-practice-view=drill]>.rw-p-sidebar{padding:11px;min-height:210px}
.rw-p-layout[data-practice-view=drill]>.rw-p-body{padding:0 7px 18px;border:0;background:transparent}
.rw-p-layout[data-practice-view=drill]>.rw-p-body>.rw-p-kicker{padding:0 0 6px}
.rw-p-shelf{display:grid;gap:8px;min-width:0;margin-bottom:6px;padding-bottom:9px;border-bottom:1px solid var(--edge,#354344)}
.rw-p-shelf h3{margin:0;font-size:15px}
.rw-p-shelf-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3px}
.rw-p-shelf .rw-p-shelf-tabs button,.rw-p-shelf .rw-p-shelf-body button{white-space:normal;overflow-wrap:anywhere}
.rw-p-shelf-body{display:grid;min-width:0;gap:4px}.rw-p-shelf-body p{margin:0}.rw-p-shelf-body .rw-p-shelf-create{justify-self:center}
.rw-p-shelf-filters,.rw-p-shelf-results{display:grid;gap:4px;min-width:0}
.rw-p-shelf-filters label{display:grid;gap:3px;min-width:0}
.rw-p-shelf-filters :is(input,select){display:block;width:100%;min-width:0;box-sizing:border-box}
.rw-p-shelf-filters button{justify-self:start}
.rw-p-shelf-results{max-block-size:17rem;overflow:auto;scroll-padding-block:4px;padding:3px}
@media(max-width:650px){.rw-p-shelf-filters :is(input,select,button),.rw-p-shelf-results button{min-height:44px}}
.rw-p-arena{display:grid;grid-template-rows:1fr;gap:12px;width:min(784px,100%);margin:0 auto;padding:14px 16px;background:#121212;border:1px solid #303030;border-radius:10px;min-height:643px;scroll-margin-top:54px}
.rw-p-config,.rw-p-stage{min-width:0}
.rw-p-arena[data-trainer-state=playing]{grid-template-columns:44px minmax(0,1fr)}
.rw-p-trainer-tools{display:flex;flex-direction:column;gap:6px;align-items:center}
.rw-p-trainer-tools .rw-p-icon{position:relative;display:grid;place-items:center;width:44px;height:44px;min-width:44px;padding:0;font:500 21px/1 system-ui,sans-serif;background:#1c1c1c;border:1px solid #383838;border-radius:7px;color:#ddd}
.rw-p-trainer-tools .rw-p-icon[aria-expanded=true]{border-color:#a6e184;color:#d9efcd}
.rw-p-trainer-tools .rw-p-icon:focus-visible{outline:2px solid #a6e184;outline-offset:2px}
.rw-p-trainer-tools .rw-p-icon::before{content:attr(data-glyph)}
.rw-p-icon-text{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.rw-p-trainer-context{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;font-size:12px;color:#c5c5c5;min-height:32px}
.rw-p-trainer-context>strong,.rw-p-trainer-context>span,.rw-p-trainer-trail li{padding:4px 8px;background:#202020;border:1px solid #373737;border-radius:5px}
.rw-p-trainer-trail{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin:0;padding:0;list-style:none;min-width:0}
.rw-p-trainer-trail li{white-space:nowrap}
.rw-p-trainer-trail li[data-kind=deal]{color:#eee;background:#303030}
.rw-p-trainer-context>span:last-child{border-color:#5a6657;color:#e0efdc;overflow-wrap:anywhere}
.rw-p-trainer-context strong{color:#eee}
.rw-p-active-settings:not([hidden]){display:grid;justify-items:center;gap:12px;margin-top:12px;padding:12px;border:1px solid #373737;border-radius:7px}
.rw-p-active-settings h3:focus-visible,.rw-p-active-settings button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.rw-p-active-settings .rw-p-settings-close{min-height:44px}
@media(max-width:600px){
  .rw-p-arena[data-trainer-state=playing]{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr}
  .rw-p-trainer-tools{flex-direction:row}
}
.rw-p-config{max-width:544px;width:100%;align-self:center;text-align:center}
.rw-p-config .rw-p-row{margin:8px 0}
.rw-p-stage{display:flex;flex-direction:column;align-items:stretch}
/* Leave the legacy replay felt untouched. */
.rw-p-stage .rw-p-trainer-felt{
  position:relative;display:grid;place-items:center;box-sizing:border-box;
  width:min(544px,100%);height:222px;margin:31px auto 37px;
  background:#121212;border:1px solid #3a3a3a;border-radius:999px;color:#ededed
}
.rw-p-arena[data-trainer-state=playing] .rw-p-trainer-felt{width:100%;height:279px}
.rw-p-trainer-center{display:grid;place-items:center;gap:6px;text-align:center}
.rw-p-trainer-felt .rw-p-board{flex-wrap:nowrap;gap:3px}
.rw-p-trainer-felt .rw-p-card{box-sizing:border-box;min-width:0;width:34px;height:48px;padding:2px;border-radius:4px}
.rw-p-trainer-center .rw-p-board{min-height:58px}
.rw-p-trainer-center .rw-p-board .rw-p-card{height:58px}
.rw-p-card[data-suit=s]{background:var(--spade-face,#f3ca52);color:var(--spade-ink,#241b09)}.rw-p-card[data-suit=h]{background:var(--heart-face,#9c333c);color:#fff}.rw-p-card[data-suit=d]{background:var(--diamond-face,#286692);color:#fff}.rw-p-card[data-suit=c]{background:var(--club-face,#326346);color:#fff}
.rw-p-trainer-felt .rw-p-card.back{background:#222;color:#aaa;border:1px solid #414141}
.rw-p-trainer-pot{font-size:13px;font-variant-numeric:tabular-nums;color:#eee}
.rw-p-trainer-stack{font-size:11px;color:#bbb}
.rw-p-trainer-seat{
  position:absolute;left:50%;display:grid;justify-items:center;grid-template-columns:84px 60px 84px;
  align-items:center;column-gap:7px;max-width:100%;transform:translate(-50%,-50%);
}
.rw-p-trainer-seat[data-seat=opponent]{top:0}
.rw-p-trainer-seat[data-seat=hero]{top:100%}
@media(min-width:601px){
  .rw-p-arena[data-trainer-state=setup] .rw-p-trainer-felt{margin-top:49px}
  .rw-p-arena[data-trainer-state=playing] .rw-p-trainer-seat[data-seat=opponent]{left:30%;top:4%}
  .rw-p-arena[data-trainer-state=playing] .rw-p-trainer-seat[data-seat=hero]{left:70%;top:96%}
}
.rw-p-trainer-seat .rw-p-board{grid-column:1;justify-self:end}
.rw-p-trainer-seat .rw-p-board .rw-p-card{height:37px;min-height:37px;width:28px;font-size:13px}
.rw-p-seat-role{
  grid-column:2;display:grid;place-items:center;width:60px;height:60px;box-sizing:border-box;
  background:#202020;border:1px solid #444;border-radius:50%;font-size:14px;font-weight:800;
}
.rw-p-trainer-seat[data-turn=true] .rw-p-seat-role{border-color:#a6e184;box-shadow:0 0 0 2px #a6e1842a;color:#e5f6d7}
.rw-p-seat-label{grid-column:3;justify-self:start;font-size:11px;color:#bbb;text-align:left;line-height:1.2}
.rw-p-stage .rw-p-action-bar{
  display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,132px),1fr));gap:6px;width:100%;
  margin:0 auto 5px;
}
.rw-p-stage .rw-p-action-bar button{
  min-height:44px;width:100%;padding:8px 5px;white-space:normal;overflow-wrap:anywhere;
  font-weight:750;border:1px solid transparent;background:#4a4a4a;color:#fff;
}
@media(min-width:601px){.rw-p-arena[data-trainer-state=playing] .rw-p-action-bar button{min-height:58px}}
.rw-p-stage .rw-p-action-bar button[data-action-tone=fold]{background:#2d659b}
.rw-p-stage .rw-p-action-bar button[data-action-tone=passive]{background:#286943}
.rw-p-stage .rw-p-action-bar button[data-action-tone=aggressive]{background:#9a393d}
.rw-p-stage .rw-p-action-bar button:focus-visible{outline:2px solid #fff;outline-offset:2px}
.rw-p-stage .rw-p-action-bar button:disabled:not(.active){opacity:.55}
.rw-p-stage .rw-p-action-bar button.active{outline:2px solid #eee;outline-offset:-2px}

.rw-p-trainer-feedback{display:grid;gap:10px;margin:0 0 6px;padding:10px 12px;background:#1a1a1a;border:1px solid #3a3a3a;border-radius:7px}
.rw-p-trainer-feedback[aria-busy=true]{opacity:.82}
.rw-p-trainer-feedback p{margin:0}
.rw-p-trainer-review{display:grid;gap:8px}
.rw-p-trainer-review-data{width:100%;table-layout:fixed;border-collapse:collapse}
.rw-p-trainer-review-data :is(th,td){padding:5px 4px;border-bottom:1px solid #373737;text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.rw-p-trainer-review-data :is(th,td):first-child{text-align:left;width:46%}
.rw-p-trainer-review-data tr[data-selected=true]{background:#252c23;color:#e2f2d7}
.rw-p-trainer-continue{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.rw-p-trainer-continue button{min-height:44px}
.rw-p-trainer-continue button:focus-visible{outline:2px solid #a6e184;outline-offset:2px}
@media(max-width:600px){.rw-p-trainer-continue button{flex:1 1 135px}}
.rw-p-stage .rw-p-row{justify-content:center}
.rw-p-stage .rw-p-setup-actions{margin:0;padding-top:10px}
.rw-p-setup-options{width:100%;text-align:center;margin-top:auto}
.rw-p-setup-options summary{margin:0 auto;cursor:pointer;font-size:13px;width:fit-content;padding:7px 12px;border:1px solid var(--edge,#354344);border-radius:5px}
.rw-p-setup-options .rw-p-row{justify-content:center}
.rw-p-rng-setting{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 7px;cursor:pointer}
.rw-p-rng-setting input{margin:0;flex:none;width:18px;height:18px}
.rw-p-rng-roll{font-variant-numeric:tabular-nums}
.rw-p-trainer-board{display:block;max-width:365px}.rw-p-trainer-board input{width:100%;min-height:44px;font-size:16px}
/* Let the desktop history toolbar occupy unused space above the card, rather
   than reserving another full row above both columns. */
@media(min-width:991px){
  #practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=drill]){position:relative;padding-top:7px;margin-inline:-5px -12px}
  #practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=drill])>#practiceTools{position:absolute;inset:7px 12px auto auto;margin:0;z-index:1}
  .rw-p-layout[data-practice-view=drill]>.rw-p-body{padding-top:13px}
}
@media(max-width:820px){
  .rw-p-layout[data-practice-view=drill]{grid-template-columns:minmax(0,1fr)}
  .rw-p-layout[data-practice-view=drill]>.rw-p-body{grid-area:1/1}
  .rw-p-layout[data-practice-view=drill]>.rw-p-sidebar{grid-area:2/1;display:flex;min-height:0}
  .rw-p-shelf{flex-basis:100%}.rw-p-arena{min-height:0}
}
@media(max-width:600px){
  .rw-p-arena{padding:8px;gap:6px;scroll-margin-top:96px}
  .rw-p-config>.rw-p-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .rw-p-config>.rw-p-row label,.rw-p-config>.rw-p-row select{min-width:0;max-width:100%}
  .rw-p-config>.rw-p-loaded-preset-actions{display:flex}
  .rw-p-loaded-preset-actions button{flex:1 1 130px;min-width:0;min-height:44px}
  .rw-p-stage .rw-p-trainer-felt,.rw-p-arena[data-trainer-state=playing] .rw-p-trainer-felt{height:190px}
  .rw-p-trainer-seat{grid-template-columns:62px 52px 62px;column-gap:4px}
  .rw-p-seat-role{width:52px;height:52px}
  .rw-p-stage .rw-p-row button,.rw-p-layout[data-practice-view=drill]>.rw-p-sidebar>button{white-space:normal;overflow-wrap:anywhere;max-width:100%}
  .rw-p-stage .rw-p-fact,.rw-p-config p{overflow-wrap:anywhere}
}
/* Presets management is independent of the Trainer and Sessions layout. */
@media(min-width:821px){
  .rw-p-layout[data-practice-view=presets]>.rw-p-sidebar{grid-area:1/1}
  .rw-p-layout[data-practice-view=presets]>.rw-p-body{grid-area:1/2}
}
.rw-p-presets-header,.rw-p-presets-bar{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.rw-p-presets-header{justify-content:flex-start}.rw-p-presets-header h2{margin:0}.rw-p-presets-header .rw-p-row,.rw-p-presets-bar .rw-p-row{margin:0}
.rw-p-presets-bar{justify-content:flex-start}.rw-p-presets-bar>.rw-p-presets-arrange{margin-left:auto}
.rw-p-presets-bar{border-bottom:1px solid var(--edge,#354344);padding:7px 0;margin:0 0 10px}
.rw-p-presets-bar button[aria-pressed=true]{border-color:#87cda4;color:#cef0d9;background:#274237}
.rw-p-presets-bar label{display:flex;align-items:center;gap:5px}
.rw-p-presets-empty{display:grid;place-content:center;min-height:238px;text-align:center;background:rgba(127,127,127,.04);border:1px dashed var(--edge,#354344);border-radius:8px;padding:12px}
.rw-p-presets-empty h3,.rw-p-presets-empty p{margin:2px 0}
.rw-p-presets-editor{padding:12px;margin-bottom:10px;border:1px solid var(--edge,#354344);border-radius:8px}
.rw-p-presets-editor h3{margin:0}.rw-p-presets-fields{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.rw-p-presets-fields :is(input,select){width:100%;min-width:0}.rw-p-presets-actions{margin:0}
@media(min-width:661px){
  .rw-p-presets-header .rw-p-presets-icon{position:relative;width:32px;min-height:32px;padding:0;font-size:18px;line-height:1}
  .rw-p-presets-icon>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  .rw-p-presets-create::before{content:'+'}.rw-p-presets-import::before{content:'↥'}
}
@media(max-width:660px){.rw-p-presets-fields{grid-template-columns:repeat(2,minmax(0,1fr))}.rw-p-presets-header button{white-space:normal;text-align:left}}
@media(max-width:570px){
  .rw-p-presets-header button,.rw-p-presets-bar button,.rw-p-presets-editor button{min-height:44px}
  .rw-p-presets-fields :is(input,select){min-height:44px;font-size:16px}
  .rw-p-presets-fields label:first-child{grid-column:1/-1}
  .rw-p-presets-list .rw-p-data{max-height:none;overflow:visible}
  .rw-p-presets-list :is(table,tbody){display:block}
  .rw-p-presets-list thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .rw-p-presets-list tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:10px 0;border-top:1px solid var(--edge,#354344)}
  .rw-p-presets-list td{display:block;min-width:0;border:0;padding:0;white-space:normal;overflow-wrap:anywhere}
  .rw-p-presets-list td:first-child,.rw-p-presets-list td:last-child{grid-column:1/-1}
  .rw-p-presets-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .rw-p-presets-actions button{min-height:44px;white-space:normal}
}
.rw-p-presets-port label,.rw-p-presets-port textarea{display:block;width:100%;min-width:0}
.rw-p-presets-port textarea{box-sizing:border-box;resize:vertical;font-size:16px}
.rw-p-presets-port input[type=file]{max-width:100%;white-space:normal}
.rw-p-presets-port :is(textarea,input,button){scroll-margin-top:94px}
.rw-p-presets-editor input,.rw-p-presets-list button,.rw-p-presets-create{scroll-margin-top:94px}
.rw-p-drill-tag-filters{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;min-width:0;margin:0 0 8px;padding:8px;border:1px solid var(--edge,#354344)}
.rw-p-drill-tag-filters legend{padding:0 4px}
.rw-p-drill-tag-filters label{display:flex;align-items:center;gap:6px;margin:0;overflow-wrap:anywhere;min-width:0}
.rw-p-drill-tag-filters select{margin:0;width:auto;min-width:0}
.rw-p-drill-tag-choices{display:flex;flex-wrap:wrap;gap:4px 10px;min-width:0}
.rw-p-drill-tag-choices input{width:auto;margin:0}
.rw-p-drill-tag-list{display:block;white-space:normal;overflow-wrap:anywhere}
@media(max-width:570px){.rw-p-drill-tag-filters button,.rw-p-drill-tag-filters select,.rw-p-drill-tag-choices label{min-height:44px}}
/* Saved rounds: full-width list below the global Practice menu. */
.rw-p-layout[data-practice-view=sessions]{grid-template-columns:minmax(0,1fr);gap:10px}
.rw-p-layout[data-practice-view=sessions]>.rw-p-sidebar{display:flex;flex-wrap:wrap;padding:8px}
.rw-p-layout[data-practice-view=sessions]>.rw-p-sidebar>.rw-p-kicker{flex-basis:100%}
.rw-p-layout[data-practice-view=sessions]>.rw-p-body{background:transparent;border:0;padding:0 2px;min-height:200px}
.rw-p-layout[data-practice-view=sessions]>.rw-p-body>.rw-p-kicker{display:none}
@media(min-width:991px){
  #practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=sessions]){position:relative;padding-top:8px}
  #practice:has(#classicPractice:not([hidden])>.rw-p-layout[data-practice-view=sessions])>#practiceTools{position:absolute;inset:7px 0 auto auto;margin:0;z-index:1}
  .rw-p-layout[data-practice-view=sessions] h2{margin-right:330px}
}

.rw-p-session-filters label,.rw-p-session-filters select{min-width:0;max-width:100%}
.rw-p-session-filters button,.rw-p-session-list button{white-space:normal}
.rw-p-session-list{display:grid;gap:7px;min-width:0}
.rw-p-session-pagination{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:6px 0 10px}.rw-p-session-pagination button{min-height:44px}.rw-p-session-pagination p{margin:0}
.rw-p-session-round{border:1px solid var(--edge,#354344);border-radius:7px;min-width:0;background:var(--panel,#1c2426)}
.rw-p-session-columns,.rw-p-session-round summary{display:grid;grid-template-columns:minmax(108px,1fr) minmax(108px,1.5fr) minmax(70px,.6fr) minmax(110px,.8fr) minmax(110px,.8fr) 14px;align-items:center;gap:9px;padding:10px 12px;overflow-wrap:anywhere}
.rw-p-session-columns{padding-block:4px;color:var(--muted,#aeb7b0);font-size:12px}
.rw-p-session-round summary{list-style:none;cursor:pointer;font-size:13px}
.rw-p-session-round summary::-webkit-details-marker{display:none}
.rw-p-session-round summary::after{content:'▸';color:#87cda4}
.rw-p-session-round[open] summary::after{content:'▾'}
.rw-p-session-round summary:focus-visible{outline:2px solid #87cda4;outline-offset:-2px;border-radius:7px}
.rw-p-session-ident{min-width:0}
.rw-p-session-detail .rw-p-note{margin:6px 0}
.rw-p-session-detail button{scroll-margin-top:94px}
.rw-p-session-detail{padding:0 12px 8px;border-top:1px solid var(--edge,#354344)}
@media(max-width:700px){
  .rw-p-session-columns{display:none}
  .rw-p-session-round summary{grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:5px;padding:9px}
  .rw-p-session-round summary::after{grid-area:1/3}
  .rw-p-session-ident{grid-area:2/1/span 1/span 2}
  .rw-p-session-round summary>:nth-child(3){grid-area:1/2}
  .rw-p-session-round summary>:nth-child(4){grid-area:3/1}
  .rw-p-session-round summary>:nth-child(5){grid-area:3/2/span 1/span 2}
  .rw-p-session-round summary>[data-total]{font-size:12px}
  .rw-p-session-round summary>[data-total]::before{content:attr(data-total) ' ';color:var(--muted,#aeb7b0)}
  .rw-p-session-detail{padding-inline:8px}
  .rw-p-session-filters{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:end}
  .rw-p-session-filters select{width:100%;font-size:16px}
  .rw-p-session-filters :is(select,button),.rw-p-session-review-return button{min-height:44px}
  .rw-p-session-detail .rw-p-data{max-height:none;overflow:visible}
  .rw-p-session-detail :is(table,tbody){display:block}
  .rw-p-session-detail thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  .rw-p-session-detail tbody tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;padding:8px 0;border-top:1px solid var(--edge,#354344)}
  .rw-p-session-detail td{display:block;padding:0;border:0;min-width:0;white-space:normal;overflow-wrap:anywhere}
  .rw-p-session-detail td:first-child,.rw-p-session-detail td:last-child{grid-column:1/-1}
  .rw-p-session-detail .rw-p-hands-column-label{display:block;color:var(--muted,#aeb7b0);font-size:11px}
  .rw-p-session-detail td:last-child button{min-height:44px;width:100%}
}

/* Range Builder only; on narrow screens configuration and matrix precede results. */
.rw-p-layout[data-practice-view=range]>.rw-p-sidebar{grid-area:1/1}.rw-p-layout[data-practice-view=range]>.rw-p-body{grid-area:1/2}
@media(max-width:820px){.rw-p-layout[data-practice-view=range]>.rw-p-body{grid-area:1/1}.rw-p-layout[data-practice-view=range]>.rw-p-sidebar{grid-area:2/1}}
.rw-p-range-work{display:grid;grid-template-columns:minmax(0,1fr) minmax(225px,.51fr);gap:10px;align-items:start}
.rw-p-range-spot,.rw-p-range-edit,.rw-p-range-result{min-width:0;border:1px solid var(--edge,#354344);border-radius:7px;padding:10px;background:var(--panel,#1c2426)}
.rw-p-range-spot{margin-bottom:10px}.rw-p-range-spot h3,.rw-p-range-result h3{margin:0}
.rw-p-range-utilities{display:flex;gap:5px;flex-wrap:wrap;margin:0 0 9px}
.rw-p-range-utilities button[aria-expanded=true]{background:#274237;color:#cef0d9}
.rw-p-range-utility{border:1px solid var(--edge,#354344);border-radius:6px;padding:8px;margin-bottom:9px;min-width:0}
.rw-p-range-utility h4{margin:0 0 5px}.rw-p-range-utility p{margin:5px 0}.rw-p-range-bulk{margin-top:10px;padding-top:8px;border-top:1px solid var(--edge,#354344);display:grid;gap:5px}.rw-p-range-bulk[hidden]{display:none}.rw-p-range-bulk select{max-width:100%;min-height:36px}.rw-p-range-bulk textarea{width:100%;min-width:0;box-sizing:border-box;resize:vertical;font-size:16px}@media(max-width:820px){.rw-p-range-bulk select,.rw-p-range-bulk button{min-height:44px}}
.rw-p-range-table{display:grid;gap:4px;margin:0}.rw-p-range-table>div{display:grid;grid-template-columns:minmax(65px,.5fr) minmax(0,1fr);gap:5px}.rw-p-range-table dd{margin:0;overflow-wrap:anywhere}
.rw-p-range-tools,.rw-p-range-results-tabs{display:flex;align-items:end;flex-wrap:wrap;gap:6px;margin:0 0 8px}
.rw-p-range-edit [aria-label='选择具体组合']{width:min(100%,240px);min-width:0}
@media(max-width:600px){.rw-p-range-edit :is([data-range-focus^=multi-],.rw-p-range-tools input),.rw-p-range-result [data-range-focus^=multi-]{min-height:44px}}
.rw-p-range-tools input{display:block;width:100%;max-width:130px;margin:0}.rw-p-range-tools label{min-width:0;overflow-wrap:anywhere}
.rw-p-range-edit button:focus-visible{outline:2px solid #beeccf;outline-offset:-2px}
.rw-p-range-edit .rw-p-grid button{min-width:0}.rw-p-range-result p{overflow-wrap:anywhere}
.rw-p-range-assessment{margin-top:10px;padding-top:10px;border-top:1px solid var(--edge,#354344)}
.rw-p-range-assessment h4{margin:0 0 8px}
.rw-p-range-assessment .rw-p-data :is(td,th){white-space:normal;overflow-wrap:anywhere;padding:5px}
.rw-p-range-assessment .rw-p-data button{white-space:normal}
@media(max-width:820px){.rw-p-range-assessment button[aria-controls="rw-p-submitted-combos"],#rw-p-submitted-combos>button{min-height:44px}}
.rw-p-range-edit .rw-p-grid button[data-range-pinned=true]{box-shadow:inset 0 0 0 2px #c9a65e}
.rw-p-range-combos{margin:10px 0 0;padding:8px;border:1px solid var(--edge,#354344);border-radius:6px;min-width:0}
.rw-p-range-combos h4,.rw-p-range-combos p{margin:4px 0 8px}
.rw-p-range-combo-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:5px;padding:0;margin:0;list-style:none}
.rw-p-range-combo-list li{display:flex;gap:4px;min-width:0}
.rw-p-range-combo-list button:first-child{flex:1;min-width:0;text-align:left;white-space:normal}
.rw-p-range-combos button,.rw-p-range-combos select{min-height:36px}
@media(max-width:600px){.rw-p-range-edit [data-range-focus=pin],.rw-p-range-combos button,.rw-p-range-combos select{min-height:44px}}

@media(max-width:1020px){.rw-p-range-work{grid-template-columns:minmax(0,1fr)}}
@media(max-width:600px){.rw-p-range-edit,.rw-p-range-result,.rw-p-range-spot{padding:6px}.rw-p-range-edit .rw-p-grid{gap:1px}.rw-p-range-edit .rw-p-grid button{font-size:clamp(7px,2vw,10px)}}

`;
const order=['preflop','flop','turn','river'];
const streetName={preflop:'翻前',flop:'翻牌',turn:'转牌',river:'河牌'};
const nCards={preflop:0,flop:3,turn:4,river:5};
const nodeTitles={oop:'OOP 首次行动',ipAfterCheck:'IP 首次行动',ipFacingBet:'IP 面对下注',oopFacingBet:'OOP 面对下注'};
const activeMode={drill:'Trainer · 决策训练',range:'Range Builder · 范围构建',sessions:'Sessions · 训练记录',stats:'Stats · 练习统计',presets:'Drills · 已存训练',hands:'Hands · 练习手牌'};
const practicePlayCards=[
  ['drill','Trainer','在训练桌上练习决策','♠'],
  ['range','Range Builder','填写范围并对照策略频率','▦'],
  ['presets','Drills','创建和复用本机训练预设','◎'],
  ['hands','Hands','回看本机练习手牌','▤'],
  ['sessions','Sessions','按轮次复盘已经保存的训练','◷'],
  ['stats','Stats','查看本机训练表现和逐街汇总','▥'],
];
const practiceHref={drill:'trainer',range:'range',presets:'drills',hands:'hands',sessions:'sessions',stats:'stats'};
const fixedRange={oop:'AKs, AKo, AQs, AJs, 77, 44, 22, QQ, JJ, QJs',ip:'AKs, AKo, AQo, ATs, 77, 44, KK, KQs, QQ, JTs, QJs'};
const btn=(label,cb,cl='')=>{const b=e('button',label,cl);b.type='button';b.onclick=cb;return b;};
const e=(tag,text=null,cl='')=>{const n=document.createElement(tag);if(text!==null)n.textContent=text;if(cl)n.className=cl;return n;};
const pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'—';
const ev=x=>Number.isFinite(x)?x.toFixed(3)+' BB':'—';
const showStreet=s=>streetName[s]??s;
const getNum=(k,v)=>Number.isFinite(Number(k))?Number(k):v;
function load(key){
  try{const x=JSON.parse(localStorage.getItem(key));return Array.isArray(x)?x:[];}
  catch{return [];}
}
function store(key,value){
  try{localStorage.setItem(key,JSON.stringify(value));return true;}
  catch{return false;}
}
function boxCards(list,backs=0){
  const box=e('div',null,'rw-p-board');
  for(const c of list){
    const s=c[1];
    const face=e('span',c[0]+({s:'♠',h:'♥',d:'♦',c:'♣'}[s]??''),'rw-p-card');
    if(/^[shdc]$/.test(s))face.setAttribute('data-suit',s);
    box.append(face);
  }
  for(let i=0;i<backs;i++)box.append(e('span','?', 'rw-p-card back'));
  return box;
}
function option(items,value,onchange,name){
  const s=e('select');s.setAttribute('aria-label',name);
  for(const [id,label] of items){const el=e('option',label);el.value=id;s.append(el);}
  if(value!=null)s.value=value;s.onchange=()=>onchange(s.value);return s;
}
function wrap(label,control){const l=e('label',label);l.append(control);return l;}
function dataTable(headers,data,{narrowCards=false,firstLabel=true}={}){
  const box=e('div',null,'rw-p-data');
  if(!data.length){box.append(e('p','暂无符合条件的记录。','rw-p-note'));return box;}
  const t=e('table'),th=e('thead'),tb=e('tbody'),head=e('tr');
  if(narrowCards){
    t.setAttribute('role','table');th.setAttribute('role','rowgroup');
    tb.setAttribute('role','rowgroup');head.setAttribute('role','row');
  }
  for(const title of headers){
    const cell=e('th',title);
    if(narrowCards){cell.setAttribute('scope','col');cell.setAttribute('role','columnheader');}
    head.append(cell);
  }
  th.append(head);
  for(const values of data){
    const row=e('tr');
    if(narrowCards)row.setAttribute('role','row');
    values.forEach((value,i)=>{
      const cell=e('td');
      if(typeof value==='string'||typeof value==='number')cell.textContent=value;
      else if(value)cell.append(value);
      if(narrowCards){
        cell.setAttribute('role','cell');
        if((i>0||firstLabel)&&i<headers.length-1){
          const label=e('span',headers[i],'rw-p-hands-column-label');
          label.setAttribute('aria-hidden','true');cell.prepend(label);
        }
      }
      row.append(cell);
    });
    tb.append(row);
  }
  t.append(th,tb);box.append(t);return box;
}
function comboMatch(a,b){const x=cards(a).sort((v,w)=>v-w),y=cards(b).sort((v,w)=>v-w);return x.length===2&&y.length===2&&x[0]===y[0]&&x[1]===y[1];}
function parseTrainerBoard(value,street){
  const n=nCards[street];
  if(!n)throw Error('翻前不能指定公共牌。');
  if(value.length>80)throw Error('指定公共牌过长。');
  const board=cards(value);
  if(board.length!==n)throw Error(showStreet(street)+'必须输入恰好 '+n+' 张公共牌。');
  return board.map(i=>deck[i]).join(' ');
}
function parseTrainerHero(value){
  if(value.length>24)throw Error('指定手牌过长。');
  const hole=cards(value);
  if(hole.length!==2)throw Error('指定手牌必须是两张不同的具体牌，例如 As Kd。');
  return hole.map(i=>deck[i]).join('');
}
export function makePracticeBoard(board,targetStreet,combo='',rand=Math.random){
  const known=cards(board),hole=cards(combo),n=nCards[targetStreet];
  if(n===undefined)throw Error('未知街道。');
  const kept=known.slice(0,n);
  if(hole.some(x=>kept.includes(x)))throw Error('公共牌与手牌冲突，无法继续。');
  const banned=new Set([...kept,...hole]);
  const pool=deck.map((_,i)=>i).filter(i=>!banned.has(i));
  while(kept.length<n){
    const at=Math.min(pool.length-1,Math.floor(rand()*pool.length));
    kept.push(pool.splice(at,1)[0]);
  }
  return kept.map(i=>deck[i]).join(' ');
}
function concreteRangeCombo(value,hand,blocked){
  if(typeof value!=='string')return null;
  try{
    const hole=cards(value).sort((a,b)=>a-b);
    if(hole.length!==2||hole.some(x=>blocked.has(x))||handClass(...hole)!==hand)return null;
    return hole.map(x=>deck[x]).join('');
  }catch{return null;}
}
export function rangeComparison(rows,edits,board=[]){
  const classes=new Map(),blocked=new Set(board);
  for(const h of rows){
    if(!Number.isFinite(h.reach)||h.reach<=0||!Number.isFinite(h.p))continue;
    const combo=concreteRangeCombo(h.combo,h.hand,blocked);
    // Legacy tables without a combo still permit class edits. A malformed
    // concrete combo, on the other hand, cannot contribute to scoring.
    if(h.combo!=null&&!combo)continue;
    const g=classes.get(h.hand)??{reach:0,mix:0,combos:new Map()};
    const c=g.combos.get(combo)??{reach:0,mix:0,combo};
    c.reach+=h.reach;c.mix+=h.p*h.reach;g.combos.set(combo,c);
    g.reach+=h.reach;g.mix+=h.p*h.reach;classes.set(h.hand,g);
  }
  let reach=0,loss=0,n=0,total=0,nCombos=0,filledCombos=0;
  for(const [k,g] of classes){
    g.freq=g.mix/g.reach;total+=g.reach;
    let filled=0,userMix=0,refMix=0,error=0;
    for(const [combo,c] of g.combos){
      c.freq=c.mix/c.reach;
      if(combo)nCombos++;
      const override=combo&&Object.hasOwn(edits,'combo:'+combo);
      const user=override?edits['combo:'+combo]:Object.hasOwn(edits,k)?edits[k]:null;
      if(!Number.isFinite(user)||user<0||user>1)continue;
      c.user=user;c.override=!!override;
      if(combo)filledCombos++;
      filled+=c.reach;userMix+=c.reach*user;refMix+=c.reach*c.freq;error+=c.reach*Math.abs(user-c.freq);
    }
    if(filled){
      g.user=userMix/filled;g.userRef=refMix/filled;g.error=error/filled;g.filled=filled;
      g.delta=g.user-g.userRef;reach+=filled;loss+=error;n++;
    }
  }
  return {classes,n,nCombos,filledCombos,mean:reach?loss/reach:null,coverage:total?reach/total:0};
}
function editedRangeText(comparison,actionIndex){
  if(actionIndex!==0&&actionIndex!==1)return '';
  const weights=new Map();
  for(const group of comparison.classes.values()){
    for(const [combo,{user}] of group.combos){
      if(!combo||!Number.isFinite(user))continue;
      weights.set(combo,actionIndex===1?user:1-user);
    }
  }
  return [...weights].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([combo,w])=>combo+':'+w).join(', ');
}
const statsActionKey=r=>JSON.stringify([r.street,r.action]);
export function summarizePractice(rows){
  const groups=new Map();
  for(const r of rows){
    const key=statsActionKey(r);
    const g=groups.get(key)??{street:r.street,action:r.action,count:0,solverCount:0,solverLoss:0,approxCount:0,approxLoss:0};
    g.count++;
    const kind=decisionKind(r);
    if(kind==='cfr'){g.solverCount++;g.solverLoss+=r.loss;}
    else if(kind==='approx'){g.approxCount++;g.approxLoss+=r.loss;}
    groups.set(key,g);
  }
  return [...groups.values()].sort((a,b)=>order.indexOf(a.street)-order.indexOf(b.street)||String(a.action).localeCompare(String(b.action)));
}
export function groupPracticeHands(rows,query=''){
  const groups=new Map();
  for(const [index,r] of rows.entries()){
    const key=r.run??'single-'+index;
    if(!groups.has(key))groups.set(key,{key,combo:r.combo,decisions:[]});
    groups.get(key).decisions.push(r);
  }
  const words=query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return [...groups.values()].filter(h=>{
    h.decisions.sort((a,b)=>order.indexOf(a.street)-order.indexOf(b.street)||String(a.at).localeCompare(String(b.at)));
    const full=[h.combo,...h.decisions.flatMap(d=>[d.board,d.node,d.action,showStreet(d.street),d.street,d.model,d.at])].join(' ').toLowerCase();
    return words.every(w=>full.includes(w));
  });
}
const handsKey='rw-v02-drill-hands-filters';
const handsDefaults={search:'',street:'all',result:'all',sort:'recent'};
const handsDeviation=0.05;
const handsResultOptions=[['all','所有结果'],['needs-review','已评分 · 偏差 > 0.05 BB（任一模型）'],['near','已评分 · 偏差 ≤ 0.05 BB（任一模型）'],['cfr','CFR 损失 > 0.05 BB'],['approx','启发式差 > 0.05 BB'],['unscored','未评分 / 未分类']];
const handsSortOptions=[['recent','最近练习'],['cfr','CFR 损失从大到小'],['approx','启发式差从大到小']];
function loadHandsFilters(){
  try{
    const x=JSON.parse(localStorage.getItem(handsKey));
    return {search:typeof x?.search==='string'?x.search.slice(0,150):handsDefaults.search,
      street:order.includes(x?.street)?x.street:handsDefaults.street,
      result:handsResultOptions.some(([v])=>v===x?.result)?x.result:handsDefaults.result,
      sort:handsSortOptions.some(([v])=>v===x?.sort)?x.sort:handsDefaults.sort};
  }catch{return {...handsDefaults};}
}
function decisionKind(r){
  if(!Number.isFinite(r.loss)||r.loss<0)return 'unscored';
  if((r.street==='river'&&r.model==='河牌 CFR')||(['turn','river'].includes(r.street)&&r.model===jointModel))return 'cfr';
  if((r.street==='preflop'&&r.model==='翻前启发式')||(['flop','turn'].includes(r.street)&&r.model==='摊牌权益启发式'))return 'approx';
  return 'unscored';
}
function countSessionRuns(rows){
  let singles=0;
  const runs=new Set();
  for(const r of rows){
    if(r.run==null||r.run==='')singles++;
    else runs.add(r.run);
  }
  return runs.size+singles;
}
const drillId=p=>typeof p?.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(p.id)?p.id:null;
const sameDrill=(a,b)=>!!(a&&b&&(a===b||(drillId(a)&&drillId(a)===drillId(b))));
function newDrillId(){
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const raw=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('');
  return [raw.slice(0,8),raw.slice(8,12),raw.slice(12,16),raw.slice(16,20),raw.slice(20)].join('-');
}
export function summarizeDrillPerformance(records,preset){
  const id=drillId(preset);
  // Legacy decisions have no stable key; neither names nor recipe equality can link them.
  const rows=id?records.filter(r=>drillId(r?.drill)===id):[];
  const buckets={cfr:{count:0,total:0},approx:{count:0,total:0},unscored:{count:0,total:0}};
  for(const row of rows){
    const kind=decisionKind(row), item=buckets[kind];
    item.count++;
    if(kind!=='unscored')item.total+=row.loss;
  }
  return {rows,rounds:countSessionRuns(rows),...buckets};
}
function sessionStreetBreakdown(rows){
  const byStreet=new Map();
  for(const r of rows){
    const street=order.includes(r.street)?r.street:null;
    const group=byStreet.get(street)??{rows:[],cfrCount:0,cfrLoss:0,approxCount:0,approxLoss:0,unscored:0};
    group.rows.push(r);
    const kind=decisionKind(r);
    if(kind==='cfr'){group.cfrCount++;group.cfrLoss+=r.loss;}
    else if(kind==='approx'){group.approxCount++;group.approxLoss+=r.loss;}
    else group.unscored++;
    byStreet.set(street,group);
  }
  return [...order,null].flatMap(street=>{
    const g=byStreet.get(street);
    if(!g)return [];
    return [[street===null?'未知街道':showStreet(street),countSessionRuns(g.rows),g.rows.length,
      g.cfrCount,ev(g.cfrCount?g.cfrLoss/g.cfrCount:null),
      g.approxCount,ev(g.approxCount?g.approxLoss/g.approxCount:null),g.unscored]];
  });
}
function timeValue(r){const t=Date.parse(r.at);return Number.isFinite(t)?t:0;}
const statsPeriods=[['all','全部日期'],['7','最近 7 天'],['30','最近 30 天'],['90','最近 90 天'],['custom','自选日期']];
function localDateKey(time){
  const d=new Date(time), pad=n=>String(n).padStart(2,'0');
  return String(d.getFullYear()).padStart(4,'0')+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
}
function validStatsDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-'))return false;
  const time=Date.parse(value+'T00:00:00.000Z');
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value;
}
export function practiceStatsCohort(rows,{period='all',street='all',from='',to=''}={},now=Date.now()){
  const custom=period==='custom';
  const dateError=custom?(!from&&!to?'empty':(from&&!validStatsDate(from))||(to&&!validStatsDate(to))?'invalid':from&&to&&from>to?'reversed':null):null;
  const finitePeriod=!custom&&statsPeriods.some(([value])=>value===period&&value!=='all');
  let start=-Infinity;
  if(finitePeriod){
    const day=new Date(now);day.setHours(0,0,0,0);day.setDate(day.getDate()-Number(period)+1);start=+day;
  }
  const records=[], days=new Map();
  for(const record of dateError?[]:rows){
    if(street!=='all'&&record.street!==street)continue;
    const time=Date.parse(record.at), dated=Number.isFinite(time);
    if(finitePeriod&&(!dated||time<start||time>now))continue;
    const day=dated?localDateKey(time):'';
    if(custom&&(!dated||(from&&day<from)||(to&&day>to)))continue;
    records.push(record);
    const group=days.get(day)??[];
    group.push(record);days.set(day,group);
  }
  const groups=summarizePractice(records);
  const summary=groups.reduce((result,g)=>{
    result.cfr.count+=g.solverCount;result.cfr.loss+=g.solverLoss;
    result.approx.count+=g.approxCount;result.approx.loss+=g.approxLoss;
    return result;
  },{cfr:{count:0,loss:0},approx:{count:0,loss:0}});
  return {records,groups,summary,dateError,rounds:countSessionRuns(records),unscored:records.length-summary.cfr.count-summary.approx.count,
    days:[...days].sort(([a],[b])=>b.localeCompare(a)).map(([date,rows])=>({date,rounds:countSessionRuns(rows),decisions:rows.length}))};
}
function matchesHandResult(kind,loss,result){
  if(result==='all')return true;
  if(kind==='unscored')return result==='unscored';
  if(result==='near')return loss<=handsDeviation;
  return (result==='needs-review'||result===kind)&&loss>handsDeviation;
}
function rankedHands(rows,{search,street,result,sort},cohort=null){
  return groupPracticeHands(rows,search).flatMap(g=>{
    const matches=g.decisions.map((r,i)=>({r,i,kind:decisionKind(r)})).filter(({r,kind})=>
      (!cohort||cohort.has(r))&&(street==='all'||r.street===street)&&matchesHandResult(kind,r.loss,result));
    if(!matches.length)return [];
    const cfr=matches.filter(x=>x.kind==='cfr').sort((a,b)=>b.r.loss-a.r.loss)[0];
    const approx=matches.filter(x=>x.kind==='approx').sort((a,b)=>b.r.loss-a.r.loss)[0];
    const rank=sort==='cfr'?cfr:sort==='approx'?approx:null;
    const focus=(rank??(result==='cfr'?cfr:result==='approx'?approx:null)??matches[0]).i;
    const recent=g.decisions.reduce((a,b)=>timeValue(a)>=timeValue(b)?a:b);
    return [{...g,focus,matches:matches.length,matchedDecisions:matches.map(x=>x.i),cfr:cfr?.r.loss,approx:approx?.r.loss,rank:rank?.r.loss??-1,recent}];
  }).sort((a,b)=>b.rank-a.rank||timeValue(b.recent)-timeValue(a.recent));
}
export function normalizePracticeTree(node){
  if(!node||node.terminal||!Array.isArray(node.actions)||!node.actions.length||!Array.isArray(node.hands))return null;
  const actions=node.actions.map(a=>a.label), actionKeys=node.actions.map(a=>a.key);
  if(actions.some(a=>typeof a!=='string'))return null;
  const hands=node.hands.filter(h=>h.reach>0&&Array.isArray(h.frequencies)&&h.frequencies.length===actions.length);
  return {...node,actions,actionKeys,treeActions:node.actions.map(({key,amount,child})=>({key,amount,child})),hands};
}
// Only the applied, unlocked river tree can supply exact combo reach and
// a complete distribution across every legal action. Never infer missing mass.
export function practiceMultiRangeContext(node,solution){
  const origin=captureRiverTreeOrigin(node,solution);
  if(!origin||node.actions.length<3||!Array.isArray(node.invested)||node.invested.length!==2||
    !node.invested.every(v=>Number.isFinite(v)&&v>=0&&v<=origin.config.stack))return null;
  const labels=node.actions.map(a=>a.label);
  if(labels.some(a=>typeof a!=='string'||!a.trim())||new Set(labels).size!==labels.length)return null;
  const board=cards(origin.config.board),blocked=new Set(board),seen=new Set(),rows=[];
  let total=0;
  if(!Array.isArray(node.hands))return null;
  for(const h of node.hands){
    if(!Number.isFinite(h.reach)||h.reach<0)return null;
    if(h.reach===0)continue;
    const combo=concreteRangeCombo(h.combo,h.hand,blocked),p=h.frequencies;
    if(!combo||seen.has(combo)||!Array.isArray(p)||p.length!==labels.length||
      p.some(x=>!Number.isFinite(x)||x<0||x>1)||Math.abs(p.reduce((a,b)=>a+b,0)-1)>1e-8)return null;
    seen.add(combo);total+=h.reach;rows.push({combo,hand:h.hand,reach:h.reach,p:[...p]});
  }
  if(!rows.length||Math.abs(total-node.reach)>Math.max(1e-10,total*1e-8))return null;
  return {origin,rows,total,labels,board,actor:node.actor,
    currentPot:origin.config.pot+node.invested.reduce((sum,amount)=>sum+amount,0),
    key:JSON.stringify(['multi-range-v1',origin,labels,rows])};
}
function validMultiRangeMix(mix,count){
  return Array.isArray(mix)&&mix.length===count&&Array.from(mix).every(v=>Number.isInteger(v)&&v>=0&&v<=100)&&mix.reduce((a,b)=>a+b,0)===100;
}
export function multiRangeComparison(context,edits){
  const {labels,rows,total}=context, count=labels.length;
  const user=Array(count).fill(0),reference=Array(count).fill(0);
  let weight=0,loss=0,filled=0;
  for(const row of rows){
    const mix=edits[row.combo];
    if(!validMultiRangeMix(mix,count))continue;
    filled++;weight+=row.reach;
    for(let i=0;i<count;i++){
      const p=mix[i]/100;
      user[i]+=p*row.reach;reference[i]+=row.p[i]*row.reach;
      loss+=Math.abs(p-row.p[i])*row.reach/2;
    }
  }
  return {filled,coverage:total?weight/total:0,distance:weight?loss/weight:null,
    user:weight?user.map(p=>p/weight):null,reference:weight?reference.map(p=>p/weight):null};
}
export function multiRangeDraftCsv({rows,labels},edits){
  const csvField=text=>'"'+(/^\s*[=+@-]|^[\t\r\n]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';
  const lines=[];
  for(const {combo} of rows){
    const mix=edits[combo];
    if(!validMultiRangeMix(mix,labels.length))continue;
    for(let i=0;i<labels.length;i++)lines.push([csvField(combo),csvField(labels[i]),mix[i]].join(','));
  }
  return lines.length?'\uFEFFcombo,action,frequency_percent\r\n'+lines.join('\r\n')+'\r\n':'';
}
export function practiceOptions(node,hand){
  return node.actions.map((label,i)=>({label,...(node.treeActions?.[i]??{}),frequency:hand.frequencies?.[i]??(i?hand.p:1-hand.p),value:hand.ev?.[i]??null}));
}
export function gradePracticeChoice(node,hand,i){
  const options=practiceOptions(node,hand), selected=options[i];
  if(!selected)return null;
  const vals=options.map(x=>x.value);
  const loss=vals.every(Number.isFinite)?Math.max(...vals)-vals[i]:null;
  return {selected,options,loss};
}
const weighted=rows=>{
  const hands=rows.filter(h=>h.reach>0);
  if(!hands.length)return null;
  let v=Math.random()*hands.reduce((s,h)=>s+h.reach,0);
  return hands.find(h=>(v-=h.reach)<0)??hands.at(-1);
};
function modelLabel(street){return street==='river'?'河牌 CFR':street==='preflop'?'翻前启发式':'摊牌权益启发式';}
function actionKey(node,i){
  const direct=node.actionKeys?.[i];if(direct)return String(direct).toLowerCase();
  const a=node.actions[i]?.toLowerCase()??'';
  if(/弃牌|fold/.test(a))return 'fold';if(/过牌|check/.test(a))return 'check';if(/跟注|call/.test(a))return 'call';if(/加注|raise/.test(a))return 'raise';if(/下注|bet/.test(a))return 'bet';return '';
}
function configFor(config,target,combo,forceNewRunout){
  let cfg={...config};
  const oldBoard=cards(cfg.board??'');
  cfg.board=makePracticeBoard(forceNewRunout?'':oldBoard.map(i=>deck[i]).join(' '),target,combo);
  if(target==='river'){
    const as=parseRange(cfg.oop,cards(cfg.board)).length;
    const bs=parseRange(cfg.ip,cards(cfg.board)).length;
    if(!as||!bs)throw Error('此牌面阻断了一个范围，请重新抽题。');
    cfg.iterations=Math.max(20,Math.min(getNum(cfg.iterations,1600),Math.floor(50e6/(as*bs))));
  }
  return cfg;
}
// Store a recipe, not the strategy or the sampled opponent's cards.
const validMoney=x=>Number.isFinite(x)&&x>0&&x<=1e5;
const validRange=x=>typeof x==='string'&&x.trim().length>0&&x.length<=16000;
const validBoard=board=>{
  const parts=typeof board==='string'?board.split(' '):[];
  return parts.length===5&&new Set(parts).size===5&&parts.every(x=>deck.includes(x));
};
const jointModel='转河联合 CFR';
const validIterations=x=>Number.isInteger(x)&&x>=20&&x<=10000;
const validTreeNode=id=>typeof id==='string'&&/^r(?:\.[0-6]){0,6}$/.test(id);
const actionRecords=(list,limit)=>{
  if(!Array.isArray(list)||list.length>limit)return null;
  const out=[];
  for(const a of list){
    const {key,amount,child}=a??{};
    const [type,target]=typeof key==='string'?key.split(':'):[];
    if(!validTreeNode(child)||!Number.isFinite(amount)||amount<0||amount>1e5||
      (!['check','fold','call'].includes(key)&&
        (!['bet','raise'].includes(type)||!validMoney(Number(target))||key!==type+':'+Number(target))))return null;
    out.push({key,amount,child});
  }
  return out;
};
function readRiverTreeOrigin({kind,version,nodeId,config:c,path,actions}){
  if(typeof version!=='string'||!/^river-tree-cfr-\d+$/.test(version)||!validTreeNode(nodeId)||
    !c||!Array.isArray(c.locks)||c.locks.length!==0||!validBoard(c.board)||!validMoney(c.pot)||!validMoney(c.stack)||
    !validIterations(c.iterations)||![c.oop,c.ip].every(validRange)||!Number.isInteger(c.maxRaises)||c.maxRaises<0||c.maxRaises>3)return null;
  const sizes=a=>Array.isArray(a)&&a.length<=5&&a.every((x,i)=>validMoney(x)&&x<=c.stack&&(!i||a[i-1]<x));
  if(!sizes(c.betSizes)||!c.betSizes.length||!sizes(c.raiseSizes))return null;
  const trail=actionRecords(path,5), choices=actionRecords(actions,7);
  const prefixes=nodeId.split('.').slice(1).map((_,i)=>nodeId.split('.').slice(0,i+2).join('.'));
  if(!trail||trail.length!==prefixes.length||trail.some((a,i)=>a.child!==prefixes[i])||!choices?.length||
    choices.some((a,i)=>a.child!==nodeId+'.'+i))return null;
  const {board,pot,stack,betSizes,raiseSizes,maxRaises,iterations,oop,ip}=c;
  return {kind,version,nodeId,config:{board,pot,stack,betSizes:[...betSizes],raiseSizes:[...raiseSizes],maxRaises,iterations,oop:oop.trim(),ip:ip.trim(),locks:[]},path:trail,actions:choices};
}
function treePath(solution,nodeId){
  if(solution?.root!=='r'||!Array.isArray(solution.nodes)||!validTreeNode(nodeId))return null;
  const nodes=new Map(solution.nodes.map(n=>[n?.id,n]));
  if(nodes.size!==solution.nodes.length)return null;
  const path=[];
  let parent='r';
  for(const i of nodeId.split('.').slice(1)){
    const child=parent+'.'+i, n=nodes.get(parent), a=n?.actions?.[Number(i)];
    if(n?.terminal||(n?.actor!==0&&n?.actor!==1)||a?.child!==child)return null;
    path.push(a);parent=child;
  }
  const node=nodes.get(nodeId);
  if(!node||node.terminal||(node.actor!==0&&node.actor!==1)||!(node.reach>0))return null;
  const normalized=normalizePracticeTree(node);
  return normalized?.hands.length?{node,normalized,path}:null;
}
export function captureRiverTreeOrigin(node,solution){
  const selection=treePath(solution,node?.id);
  if(!selection||selection.node!==node||solution.street!=='river')return null;
  return readRiverStudyOrigin({kind:'custom-river-tree-v1',version:solution.version,nodeId:node.id,
    config:solution.cfg,path:selection.path,actions:node.actions});
}

// Joint routes contain one public deal edge; exact action key, amount and child
// must agree on every step. In particular a node index does not identify a size.
const jointNodeId=id=>typeof id==='string'&&/^r(?:\.(?:0|[1-9]\d?)){0,13}$/.test(id);
const jointActor=a=>a===0||a===1;
const validJointStreet=s=>s==='turn'||s==='river';
const jointActionRecord=(a,allowDeal)=>{
  const {key,amount,child}=a??{};
  if(!jointNodeId(child)||!Number.isFinite(amount)||amount<0||amount>1e5||typeof key!=='string')return null;
  if(key.startsWith('deal:')){
    const card=key.slice(5);
    return allowDeal&&amount===0&&deck.includes(card)&&a.card===card?{key,amount,child,card}:null;
  }
  const [type,target]=key.split(':');
  if(!['check','fold','call'].includes(key)&&(!['bet','raise'].includes(type)||!validMoney(Number(target))||key!==type+':'+Number(target)))return null;
  return {key,amount,child};
};
export function readJointStudyOrigin(value){
  const {kind,version,config:c,nodeId,path,actions,actor,street,river,invested}=value??{};
  if(kind!=='custom-turn-river-v1'||typeof version!=='string'||!/^turn-river-joint-cfr-\d{1,6}$/.test(version)||
    !jointNodeId(nodeId)||!jointActor(actor)||!validJointStreet(street)||!c||[c.lock,c.locks,c.riverDeck].some(x=>x!==undefined)||
    !validMoney(c.pot)||!validMoney(c.stack)||!validIterations(c.iterations)||![c.oop,c.ip].every(validRange)||
    !Array.isArray(invested)||invested.length!==2||!invested.every(x=>Number.isFinite(x)&&x>=0&&x<=c.stack))return null;
  const board=typeof c.board==='string'?c.board.split(' '):[];
  if(board.length!==4||new Set(board).size!==4||!board.every(x=>deck.includes(x))||
    (street==='river'?(!deck.includes(river)||board.includes(river)):river!==null))return null;
  const {pot,stack,oop,ip,iterations}=c;
  const config={board:board.join(' '),pot,stack,oop:oop.trim(),ip:ip.trim(),iterations};
  for(const prefix of ['turn','river']){
    for(const suffix of ['Bets','Raises']){
      const k=prefix+suffix,a=c[k];
      if(!Array.isArray(a)||a.length>4||!Array.from(a).every((x,i)=>validMoney(x)&&x<=stack&&(!i||a[i-1]<x)))return null;
      config[k]=[...a];
    }
    const k=prefix+'MaxRaises',z=c[k];
    if(!Number.isInteger(z)||z<0||z>3)return null;
    config[k]=z;
  }
  const parts=nodeId.split('.'),depth=parts.length-1;
  if(!Array.isArray(path)||path.length!==depth||!Array.isArray(actions)||!actions.length||actions.length>6)return null;
  const trail=Array.from(path,a=>jointActionRecord(a,true)),menu=Array.from(actions,a=>jointActionRecord(a,false));
  if(trail.some((a,i)=>a?.child!==parts.slice(0,i+2).join('.'))||menu.some((a,i)=>a?.child!==nodeId+'.'+i))return null;
  const dealt=trail.filter(a=>a.card);
  if(street==='river'?(dealt.length!==1||dealt[0].card!==river||trail.indexOf(dealt[0])<2):dealt.length!==0)return null;
  return {kind,version,config,nodeId,path:trail,actions:menu,actor,street,river,invested:[...invested]};
}
export function captureJointStudyOrigin(node,solution){
  const id=node?.id;
  if(solution?.street!=='turn'||solution.root!=='r'||solution.riverCandidates!==48||!jointNodeId(id)||node.kind!=='decision'||
    !Number.isFinite(node.reach)||!(node.reach>0)||!Array.isArray(solution.nodes)||solution.nodes.length>4096)return null;
  const by=new Map(solution.nodes.map(n=>[n?.id,n]));
  if(by.size!==solution.nodes.length||by.get(id)!==node)return null;
  const path=[];
  let current='r', street='turn', river=null;
  for(const i of id.split('.').slice(1)){
    const n=by.get(current),child=current+'.'+i,a=n?.actions?.[Number(i)];
    if(a?.child!==child||!(n.reach>0)||!(a.frequency>0)||n.street!==street)return null;
    if(n.kind==='chance'){
      if(street!=='turn'||!a.key?.startsWith('deal:'))return null;
      street='river';river=a.card;
    }else if(n.kind!=='decision'||!jointActor(n.actor)||a.key?.startsWith('deal:'))return null;
    path.push(a);current=child;
  }
  if(node.street!==street||(node.river??null)!==river)return null;
  const normalized=normalizePracticeTree(node);
  if(!normalized?.hands.some(validJointHand))return null;
  return readJointStudyOrigin({kind:'custom-turn-river-v1',version:solution.version,config:solution.cfg,
    nodeId:id,path,actions:node.actions,actor:node.actor,street,river,invested:node.invested});
}
function validJointHand(h){
  return Number.isFinite(h.reach)&&h.reach>0&&Array.isArray(h.ev)&&h.ev.length===h.frequencies.length&&Array.from(h.ev).every(Number.isFinite)&&
    Array.from(h.frequencies).every(x=>Number.isFinite(x)&&x>=0&&x<=1+1e-9)&&Math.abs(h.frequencies.reduce((sum,x)=>sum+x,0)-1)<1e-8;
}
export function resolveJointStudyNode(origin,solution){
  origin=readJointStudyOrigin(origin);
  if(!origin||solution?.version!==origin.version||!Array.isArray(solution.nodes)||solution.nodes.length>4096)return null;
  const node=solution.nodes.find(n=>n?.id===origin.nodeId);
  const actual=captureJointStudyOrigin(node,solution);
  return actual&&JSON.stringify(actual)===JSON.stringify(origin)?node:null;
}

export function readRiverStudyOrigin(value){
  const {kind,version,nodeId,config:c}=value??{};
  if(kind==='custom-river-tree-v1')return readRiverTreeOrigin(value);
  if(kind==='custom-turn-river-v1')return readJointStudyOrigin(value);
  if(kind!=='classic-custom-river-v1'||typeof version!=='string'||!/^river-cfr-\d+$/.test(version)||typeof nodeId!=='string'||!Object.hasOwn(nodeTitles,nodeId)||!c||c.street!=='river'||c.lock!==null)return null;
  const parts=typeof c.board==='string'?c.board.split(' '):[];
  if(parts.length!==5||new Set(parts).size!==5||parts.some(x=>!deck.includes(x)))return null;
  if(!['BTN','UTG','HJ','CO','SB','BB'].includes(c.position)||![c.pot,c.stack,c.bet].every(x=>Number.isFinite(x)&&x>0&&x<=1e5)||c.bet>c.stack||
    !Number.isInteger(c.iterations)||c.iterations<20||c.iterations>10000||![c.oop,c.ip].every(x=>typeof x==='string'&&x.trim().length>0&&x.length<=16000))return null;
  const {board,position,pot,stack,bet,iterations,oop,ip}=c;
  return {kind,version,nodeId,config:{street:'river',board,pot,stack,bet,iterations,position,oop,ip,lock:null}};
}
export function resolveRiverStudyNode(origin,solution){
  origin=readRiverStudyOrigin(origin);
  if(!origin||solution?.version!==origin.version||solution.street!=='river')return null;
  if(origin.kind==='custom-river-tree-v1'){
    const path=treePath(solution,origin.nodeId);
    const current=path&&captureRiverTreeOrigin(path.node,solution);
    return current&&JSON.stringify(current)===JSON.stringify(origin)?path.node:null;
  }
  const c=origin.config,s=solution.cfg;
  if(!s||s.lock!==null||
    !['board','pot','stack','bet','iterations'].every(k=>s[k]===c[k])||
    !['oop','ip'].every(k=>s[k]===c[k].trim()))return null;
  return Array.isArray(solution.nodes)?solution.nodes.find(n=>n.id===origin.nodeId)??null:null;
}
const drillFileType='river-workbench/drill-presets';
const drillFileLimit=96*1024;
const drillPresetLimit=24;
const drillConfigKeys=['board','pot','stack','bet','oop','ip','position','samples','iterations','lock'];
const ownFields=(obj,fields)=>obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(key=>fields.includes(key));
function normalizeDrillPreset(raw,{exporting=false}={}){
  if(!ownFields(raw,exporting?Object.keys(raw??{}):['name','street','nodeID','feedback','config']))throw Error('预设字段不受支持。');
  const {street,nodeID,feedback}=raw;
  const name=typeof raw.name==='string'?raw.name.trim():'';
  if(!name||name.length>48||/[\u0000-\u001F\u007F]/.test(name)||!order.includes(street)||
    typeof nodeID!=='string'||!Object.hasOwn(nodeTitles,nodeID)||!['instant','manual'].includes(feedback))throw Error('预设名称、街道、节点或反馈模式不合法。');
  const c=raw.config;
  if(!ownFields(c,exporting?Object.keys(c??{}):drillConfigKeys)||typeof c.board!=='string'||c.board.length>100)throw Error('局面字段或公共牌不合法。');
  const board=cards(c.board);
  if(![0,3,4,5].includes(board.length))throw Error('公共牌须为零张或 3 至 5 张不同的牌。');
  const pot=exporting?Number(c.pot):c.pot, stack=exporting?Number(c.stack):c.stack, bet=exporting?Number(c.bet):c.bet;
  const position=c.position??'BTN';
  const samples=c.samples==null?64:exporting?Number(c.samples):c.samples;
  const iterations=c.iterations==null?1600:exporting?Number(c.iterations):c.iterations;
  if(![pot,stack,bet].every(validMoney)||bet>stack||!['UTG','HJ','CO','BTN','SB','BB'].includes(position)||
    !Number.isInteger(samples)||samples<16||samples>128||!validIterations(iterations))throw Error('底池、筹码、下注、位置或计算参数不在支持范围。');
  let lock=null;
  if(c.lock!=null){
    if(!ownFields(c.lock,['node','freq'])||typeof c.lock.node!=='string'||!Object.hasOwn(nodeTitles,c.lock.node)||!Number.isFinite(c.lock.freq)||c.lock.freq<0||c.lock.freq>1)
      throw Error('动作锁参数不合法。');
    lock={node:c.lock.node,freq:c.lock.freq};
  }
  function range(input){
    if(!validRange(input))throw Error('双方范围须为非空的牌型或组合文本。');
    const tokens=input.trim().split(/[\s,;]+/);
    // The recipe format caps both text and expansion work, including repeated wildcards.
    if(tokens.length>1400||tokens.reduce((n,t)=>n+(t.startsWith('*')?1326:t.includes('+')?78:12),0)>18000)
      throw Error('范围项过多。');
    return tokens.join(', ');
  }
  const oop=range(c.oop), ip=range(c.ip);
  const blocking=board.slice(0,nCards[street]);
  const a=parseRange(oop,blocking), b=parseRange(ip,blocking);
  if(!a.some(x=>b.some(y=>x.a!==y.a&&x.a!==y.b&&x.b!==y.a&&x.b!==y.b)))
    throw Error('移除已发公共牌后，没有互不冲突的双方组合。');
  return {name,street,nodeID,feedback,config:{board:board.map(i=>deck[i]).join(' '),pot,stack,bet,oop,ip,position,samples,iterations,lock}};
}
const drillRecipeKey=p=>JSON.stringify([p.street,p.nodeID,p.feedback,p.config]);
const drillBytes=s=>new TextEncoder().encode(s).length;
export function writeDrillPresets(current){
  if(!Array.isArray(current)||!current.length||current.length>drillPresetLimit)throw Error('没有可导出的本机预设，或超出 24 个上限。');
  const presets=current.map(p=>normalizeDrillPreset(p,{exporting:true}));
  const json=JSON.stringify({format:drillFileType,version:1,presets},null,2);
  if(drillBytes(json)>drillFileLimit)throw Error('JSON 文件超过 96 KiB，请减少预设或缩短范围。');
  return json;
}
export function prepareDrillImport(json,current){
  if(typeof json!=='string'||!json.trim())throw Error('请选择文件或粘贴本地预设 JSON。');
  if(drillBytes(json)>drillFileLimit)throw Error('JSON 文件超过 96 KiB。');
  let payload;
  try{payload=JSON.parse(json);}catch{throw Error('不是有效的 JSON 文件。');}
  if(!ownFields(payload,['format','version','presets'])||payload.format!==drillFileType||payload.version!==1||
    !Array.isArray(payload.presets)||!payload.presets.length||payload.presets.length>drillPresetLimit)
    throw Error('仅支持 River Workbench 本地 v1 预设 JSON（1–24 个），不支持第三方文件。');
  // Parse the whole file before yielding any additions. No partially valid file can overwrite or write.
  const valid=payload.presets.map((p,i)=>{
    try{return normalizeDrillPreset(p);}catch(err){throw Error('第 '+(i+1)+' 个预设：'+err.message);}
  });
  const names=new Set(current.map(p=>p.name)), keys=new Set();
  for(const p of current)try{keys.add(drillRecipeKey(normalizeDrillPreset(p,{exporting:true})));}catch{/* existing local recipes are never changed */}
  const added=[];
  let duplicates=0, sameName=0, noRoom=0;
  for(const p of valid){
    const key=drillRecipeKey(p);
    if(keys.has(key)){duplicates++;continue;}
    if(names.has(p.name)){sameName++;continue;}
    if(current.length+added.length>=drillPresetLimit){noRoom++;continue;}
    names.add(p.name);keys.add(key);added.push(p);
  }
  return {added,duplicates,sameName,noRoom};
}
const practiceRngKey='rw-v1-trainer-show-rng';
function readPracticeRng(){
  try{return localStorage.getItem(practiceRngKey)==='true';}catch{return false;}
}
function rollPracticeRng(){
  // Separate from card dealing/strategy sampling. Reject the last 56 of 256
  // outcomes so each printed number has exactly the same probability.
  const sample=new Uint8Array(1);
  do{globalThis.crypto.getRandomValues(sample);}while(sample[0]>=200);
  return sample[0]%100+1;
}
const presetKey='rw-v02-drill-presets',historyKey='rw-v02-drill-history';
const trainingBackupLimit=5_000_000;
const trainingBackupSizeError='备份超过 5 MB（5,000,000 字节）。可保留原备份，复制后拆成多个完整 JSON 数组再逐份恢复。';
const historyVersion=value=>typeof value==='string'&&/^[a-z][a-z0-9-]{0,79}$/.test(value);
const backupFields=['modelVersion','modelIterations','run','at','street','board','combo','node','action','loss','frequency','nashConv','model','pot','bet','betSizes','stack','tree','actionKey','provenance','actions','studyOrigin','drill'];
const recordKey=r=>JSON.stringify([r.run,r.at,r.street]);
function backupCanonical(x){
  if(Array.isArray(x))return x.map(backupCanonical);
  if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,backupCanonical(x[k])]));
  return x;
}
function backupRow(x){
  const str=(v,max=120)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
  const number=v=>Number.isFinite(v)&&Math.abs(v)<=1e9;
  if(!ownFields(x,backupFields)||!str(x.run)||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(x.at)||
    !Number.isFinite(Date.parse(x.at))||new Date(x.at).toISOString()!==x.at||!order.includes(x.street)||
    !str(x.combo,8)||typeof x.board!=='string'||x.board.length>40||!str(x.node)||!str(x.action)||
    x.model!==modelLabel(x.street)&&!(x.model===jointModel&&['turn','river'].includes(x.street))||
    x.loss!==null&&(!number(x.loss)||x.loss<0)||!number(x.frequency)||x.frequency<0||x.frequency>1||
    !number(x.pot)||x.pot<=0||!number(x.stack)||x.stack<0||typeof x.tree!=='boolean'||
    x.nashConv!=null&&!number(x.nashConv)||x.bet!=null&&(!number(x.bet)||x.bet<0)||
    x.betSizes!=null&&(!Array.isArray(x.betSizes)||x.betSizes.length>16||x.betSizes.some(v=>!number(v)||v<=0))||
    x.actionKey!=null&&!str(x.actionKey,80)||x.provenance!=null&&!str(x.provenance,4000)||
    x.modelVersion!=null&&!historyVersion(x.modelVersion)||x.modelIterations!=null&&!validIterations(x.modelIterations))return false;
  const hole=cards(x.combo), board=cards(x.board);
  if(hole.length!==2||board.length!==nCards[x.street]||hole.some(value=>board.includes(value)))return false;
  if(!Array.isArray(x.actions)||x.actions.length<2||x.actions.length>20||
    x.actions.some(a=>!ownFields(a,['label','key','amount','child','frequency','value'])||!str(a.label)||
      !number(a.frequency)||a.frequency<0||a.frequency>1||a.value!==null&&!number(a.value)||
      a.key!=null&&!str(a.key)||a.child!=null&&!str(a.child)||a.amount!=null&&(!number(a.amount)||a.amount<0)))return false;
  if(!x.actions.some(a=>a.label===x.action&&a.frequency===x.frequency))return false;
  if(x.studyOrigin!=null){
    const origin=readRiverStudyOrigin(x.studyOrigin);
    if(!origin||JSON.stringify(backupCanonical(origin))!==JSON.stringify(backupCanonical(x.studyOrigin)))return false;
  }
  if(x.drill!=null){
    if(!ownFields(x.drill,['id','name','street','nodeID','feedback','config'])||x.drill.id!=null&&!drillId(x.drill))return false;
    try{const {id,...recipe}=x.drill;normalizeDrillPreset(recipe);}catch{return false;}
  }
  return true;
}
export function prepareTrainingHistoryImport(text,current){
  if(typeof text!=='string'||!text.trim())throw Error('请选择文件或粘贴训练记录 JSON。');
  if(text.length>trainingBackupLimit||new TextEncoder().encode(text).byteLength>trainingBackupLimit)throw Error(trainingBackupSizeError);
  let rows;try{rows=JSON.parse(text);}catch{throw Error('无法读取训练记录 JSON。');}
  if(!Array.isArray(rows)||!rows.length||rows.length>10000)throw Error('仅支持本应用导出的决策训练记录数组，每次 1 至 10,000 条；更多请拆成多个完整 JSON 数组。');
  const existing=new Map(), added=[], signatures=x=>JSON.stringify(backupCanonical(x));
  let duplicates=0,conflicts=0,invalid=0;
  for(const item of current){
    const key=recordKey(item),sig=signatures(item);
    if(!existing.has(key))existing.set(key,sig);
    else if(existing.get(key)!==sig)existing.set(key,null);
  }
  for(const row of rows){
    try{if(!backupRow(row)){invalid++;continue;}}catch{invalid++;continue;}
    const key=recordKey(row),sig=signatures(row);
    if(existing.has(key)){
      if(existing.get(key)===sig)duplicates++;else conflicts++;
    }else{existing.set(key,sig);added.push(row);}
  }
  // A contradictory backup must not yield a partial, order-dependent restore.
  if(conflicts||invalid)return {added:[],duplicates,conflicts,invalid};
  return {added,duplicates,conflicts,invalid};
}
function readPracticeHistory(){
  try{
    const raw=localStorage.getItem(historyKey)??null;
    const rows=raw===null?[]:JSON.parse(raw);
    // A broken or inaccessible snapshot must not be mistaken for an empty list.
    return Array.isArray(rows)?{raw,rows,readable:true}:{raw:null,rows:[],readable:false};
  }catch{return {raw:null,rows:[],readable:false};}
}
const drillTagLimit=8, drillTagLength=24;
const drillTagKey=tag=>tag.normalize('NFC').toLowerCase();
function normalizeDrillTags(values,{strict=false}={}){
  const tags=new Map();
  for(const raw of values){
    if(typeof raw!=='string')continue;
    const tag=raw.normalize('NFC').trim();
    if(!tag)continue;
    if(tag.length>drillTagLength||/[，,;；\u0000-\u001f\u007f]/.test(tag)){
      if(strict)throw Error('每个标签须为 1 到 24 个字符，不能含控制字符。');
      continue;
    }
    const key=drillTagKey(tag);
    if(!tags.has(key)&&tags.size===drillTagLimit){
      if(strict)throw Error('每个预设最多 8 个不同标签。');
      break;
    }
    if(!tags.has(key))tags.set(key,tag);
  }
  return [...tags.values()];
}
const drillTags=p=>normalizeDrillTags(Array.isArray(p?.tags)?p.tags:[]);
function drillMatchesTags(p,selected,mode){
  if(!selected.size)return true;
  const keys=new Set(drillTags(p).map(drillTagKey));
  return [...selected].reduce((matched,key)=>mode==='all'?matched&&keys.has(key):matched||keys.has(key),mode==='all');
}
// Local organization never leaves the preset list or enters recorded decisions.
function drillSnapshot({tags,...recipe}){return structuredClone(recipe);}

function practiceDecisionModel(r){
  if(typeof r.model!=='string'||!r.model)return '未记录参考模型';
  return r.tree===true&&r.model==='河牌 CFR'?'多尺寸河牌 CFR':r.model;
}
function sourceFields(fields){
  const dl=e('dl');
  for(const [label,value] of fields)dl.append(e('dt',label),e('dd',value));
  return dl;
}
const moneyBB=value=>Number.isFinite(value)?value+' BB':'未记录';
const sourceText=value=>typeof value==='string'&&value.trim()?value:'未记录';
function decisionInputFields(c){
  const sizes=arr=>Array.isArray(arr)?arr.map(moneyBB).join(' ／ ')||'无':'未记录';
  const multiStreet=Array.isArray(c.turnBets)&&Array.isArray(c.riverBets);
  return [
    ['起始底池／有效筹码',moneyBB(c.pot)+' ／ '+moneyBB(c.stack)],
    ['下注尺寸',multiStreet?'转牌 '+sizes(c.turnBets)+'；河牌 '+sizes(c.riverBets):
      Array.isArray(c.betSizes)?sizes(c.betSizes):moneyBB(c.bet)],
    ...(multiStreet?[['加注尺寸','转牌 '+sizes(c.turnRaises)+'；河牌 '+sizes(c.riverRaises)]]:
      Array.isArray(c.raiseSizes)?[['加注尺寸',sizes(c.raiseSizes)]]:[]),
    ['OOP 范围',sourceText(c.oop)],['IP 范围',sourceText(c.ip)],
  ];
}
function practiceDecisionSource(r,origin,open){
  const source=e('details',null,'rw-p-decision-source');
  source.open=open;
  source.append(e('summary','查看本次评分来源'),sourceFields([
    ['参考模型',practiceDecisionModel(r)],
    ['模型版本',sourceText(historyVersion(r.modelVersion)?r.modelVersion:origin?.version)],
    ['CFR 迭代',String((validIterations(r.modelIterations)?r.modelIterations:origin?.config?.iterations)??'未记录')],
    ['评分口径',sourceText(r.provenance)],
  ]));
  if(origin){
    source.append(e('h4','原 Study 求解输入'),sourceFields([
      ['节点 ID',origin.nodeId],['起始牌面',origin.config.board],...decisionInputFields(origin.config),
    ]));
  }else if(r.drill?.config&&typeof r.drill.config==='object'){
    const c=r.drill.config;
    source.append(e('h4','当时的预设起始设置'),
      e('p','这是作答时保存的预设，不是当前预设；后续街道的牌面与实际计算参数以该次决策的记录为准。','rw-p-note'),
      sourceFields([['起始街道／节点',showStreet(r.drill.street)+' ／ '+(nodeTitles[r.drill.nodeID]??'未记录')],
        ['起始牌面',sourceText(c.board)],...decisionInputFields(c)]));
  }else source.append(e('p','这条记录未保存完整的求解输入。不会从当前 Study 或训练配置补齐。','rw-p-note'));
  return source;
}

export function mountPractice(root,{api,getStudy,onNavigate,onRestoreStudy,onOpenStudy,hrefFor=key=>'/practice/'+practiceHref[key],trainingRoll=rollPracticeRng}){
  if(!document.querySelector('#rw-practice-style')){const style=e('style',PRACTICE_CSS);style.id='rw-practice-style';document.head.append(style);}
  const openedHistory=readPracticeHistory();
  let savedHistoryRaw=openedHistory.raw,pendingHistory=0,historyIssue=openedHistory.readable?'':'unreadable';
  let mode='drill', shelfTab='personal', extraSetup=false, street='preflop', nodeID='oop', feedback='instant', question=null, busy=false,error='', epoch=0, preset=null, sessions=openedHistory.rows, presets=load(presetKey);
  let shelfQuery='',shelfTag='';
  let activeSettings=false,trainerDecisionFocus=null,trainerFeedbackFocus=null;
  let run=null,streetPreference=false,showRng=readPracticeRng(),trainerBoard='',trainerHero='';
  let sessionStreet='all',sessionDate='all',sessionSort='recent',sessionScore='all',sessionPage=0,ratedOnly=false,edited=Object.create(null), paint=50,rangeContext=null;
  let feedbackBeforePreset=null,retainedQuestionAfterDraw=false;
  let rangeUndo=[],rangeRedo=[],rangeFocus=null,rangePin=null,rangeSuit='all',rangeResultTab='hands',rangeUtility=null,rangeBulkCategory='pair';
  let rangeExport=false,rangeExportAction=1,rangeRestored=false,rangeDraftEvicted=false,rangeSubmitted=null;
  let rangeTree=null;
  const rangeDrafts=new Map(),rangeDraftLimit=8;
  // A cache only for immutable results that have already been applied. Equal
  // recipes alone do not prove that a recomputed decision has the same policy.
  const rangeReferenceKeys=new WeakMap();
  function switchRangeDraft(key){
    if(key===rangeContext)return;
    rangeRestored=false;
    if(rangeContext&&(Object.keys(edited).length||rangeUndo.length||rangeRedo.length||rangeSubmitted)){
      rangeDrafts.set(rangeContext,{edited,rangeUndo,rangeRedo,paint,rangeFocus,rangePin,rangeSuit,rangeResultTab,rangeSubmitted});
    }
    const saved=key&&rangeDrafts.get(key);
    if(saved){rangeDrafts.delete(key);rangeRestored=true;}
    while(rangeDrafts.size>rangeDraftLimit){rangeDrafts.delete(rangeDrafts.keys().next().value);rangeDraftEvicted=true;}
    rangeContext=key;edited=saved?.edited??Object.create(null);
    rangeUndo=saved?.rangeUndo??[];rangeRedo=saved?.rangeRedo??[];
    paint=saved?.paint??50;rangeFocus=saved?.rangeFocus??null;rangePin=saved?.rangePin??null;
    rangeSuit=saved?.rangeSuit??'all';rangeResultTab=saved?.rangeResultTab??'hands';rangeSubmitted=saved?.rangeSubmitted??null;
    rangeUtility=null;rangeBulkCategory='pair';rangeExport=false;rangeExportAction=1;
  }
  let statsStreet='all',statsPeriod='all',statsFrom='',statsTo='',handsFilters=loadHandsFilters(),activeHand=null,activeDecision=0,sessionReview=null,sessionReviewFocus=false,sessionReturn=null,sessionReturning=false,treeContext=null,studyContext=null,presetDraft=null;
  let presetTab='personal',presetFilter='all',rearrangePresets=false,presetDelete=null,presetEditorFocus=false,presetReturnFocus=null,drillImport=null,drillImportFocus='',drillNotice='',drillStatsPreset=null;
  let taggedDrills=new Set(),drillTagMode='any',tagFilterFocus=null;
  const shell=e('div',null,'rw-p-layout'),sidebar=e('aside',null,'rw-p-sidebar'),body=e('section',null,'rw-p-body');
  shell.append(sidebar,body);root.replaceChildren(shell);
  let statsReview=null,statsReviewFocus=false,statsReturning=null;
  let trainerReview=null,trainerReviewFocus=false,trainerReviewButton=null;
  let trainerPresetFocus=null,trainerPresetEditButton=null,trainerStartButton=null,trainerShelfCreateButton=null;
  let trainerAdvanceButton=null,trainerNextButton=null,trainerUseStudyButton=null;
  function open(next){if(next!=='play'&&!Object.hasOwn(activeMode,next))return;statsReturning=next==='stats'&&mode==='hands'&&statsReview!==null?statsReview.source:null;if(next!=='hands'&&statsReview){statsReview=null;statsReviewFocus=false;activeHand=null;activeDecision=0;}sessionReturning=next==='sessions'&&mode==='hands'&&sessionReturn!==null;if(next!=='hands'&&next!=='sessions')sessionReturn=null;if(next!=='hands'&&sessionReview){sessionReview=null;sessionReviewFocus=false;activeHand=null;activeDecision=0;}if(mode==='presets'&&next!=='presets'){presetDraft=presetDelete=drillImport=drillStatsPreset=null;presetReturnFocus=null;drillImportFocus=drillNotice='';}const returnTrainer=next==='drill'&&mode==='hands'&&trainerReview!==null;
    if(next!=='hands'&&trainerReview){trainerReview=null;trainerReviewFocus=false;activeHand=null;activeDecision=0;}
    if(next!=='range')rangeTree=null;
    mode=next;render();
    if(next==='drill'&&trainerPresetFocus){
      const destination=trainerPresetFocus;trainerPresetFocus=null;
      if(destination==='resume'&&question&&!busy){
        if(question.choice)focusTrainerFeedback();else focusTrainerDecision();
      }else{
        const target=destination==='edit'?trainerPresetEditButton:destination==='shelf-create'?trainerShelfCreateButton:trainerStartButton;target?.focus?.();
      }
    }
    if(returnTrainer){trainerReviewButton?.focus?.({preventScroll:true});trainerReviewButton?.scrollIntoView?.({block:'nearest'});}
  }
  function navigate(next){if(onNavigate)onNavigate(next);else open(next);}
  const pickNode=(result,id)=>result?.nodes.find(n=>n.id===id);
  function focusTrainerDecision(){
    if(mode!=='drill')return;
    trainerDecisionFocus?.focus?.({preventScroll:true});
    trainerDecisionFocus?.closest?.('.rw-p-arena')?.scrollIntoView?.({block:'start',inline:'nearest'});
  }
  function focusTrainerFeedback(){
    if(mode!=='drill')return;
    trainerFeedbackFocus?.focus?.({preventScroll:true});
    trainerFeedbackFocus?.closest?.('.rw-p-trainer-feedback')?.scrollIntoView?.({block:'nearest'});
  }
  function currentOptions(){
    const st=getStudy?.()??{};
    const studyResult=st.result, sid=typeof st.node==='string'?st.node:st.node?.id;
    const base={...fixedRange,board:'As Kd 7c 4h 2s',pot:20,stack:35,bet:15,iterations:1600,position:'BTN',...studyResult?.cfg,...st.config};
    return {st,studyResult,sid,base};
  }
  async function draw({advance=false,trigger=advance?'advance':'start',useCurrentStudy=false}={}){
    if(busy)return;
    if(treeContext&&!advance)return drawTree();
    if(studyContext&&!advance)return drawStudyOrigin();
    const target=advance?order[order.indexOf(question?.street)+1]:preset?.street??street;
    if(!target)return;
    const prior=question;
    // An ordinary training series samples from its own setup, not from
    // whatever Study happens to display when the next question is requested.
    let setup=useCurrentStudy?null:prior?.setup;
    if(!preset&&!setup){
      const {st,base}=currentOptions();
      setup={base:structuredClone(base),studyStreet:st.street};
    }
    const base=advance?prior.config:preset?.config??setup.base;
    const fixed=!advance&&!preset&&trainerBoard.trim();
    const fixedHero=!advance&&!preset&&trainerHero.trim();
    const sameStudy=setup?.studyStreet===target;
    const targetNode=advance?(prior.node.id.startsWith('ip')?'ipAfterCheck':'oop'):preset?.nodeID??nodeID;
    // Validate and solve before replacing the displayed decision. In particular,
    // drafting exact cards must not destroy an unanswered hand or its feedback.
    ++epoch;const token=epoch;busy=true;error='';retainedQuestionAfterDraw=false;
    render();
    let invalidField=null;
    try{
      invalidField=fixedHero?'指定手牌':null;
      const required=advance?prior.hand.combo:fixedHero?parseTrainerHero(fixedHero):'';
      invalidField=fixed?'指定公共牌':fixedHero?'指定手牌':null;
      const cfg=configFor(fixed?{...base,board:parseTrainerBoard(fixed,target),lock:null}:base,target,required,!advance&&!fixed&&!sameStudy&&!preset);
      invalidField=null;
      const source=await api(target==='river'?'solve':'study',target==='river'?cfg:{...cfg,street:target});
      if(token!==epoch)return;
      const node=pickNode(source,targetNode);
      if(!node)throw Error('该决策节点不受这个模型支持。');
      const hand=advance?node.hands.find(h=>h.reach>0&&comboMatch(h.combo,required)):weighted(required?node.hands.filter(h=>h.reach>0&&comboMatch(h.combo,required)):node.hands);
      if(!hand&&fixedHero)invalidField='指定手牌';
      if(!hand)throw Error(advance?'该手牌没有出现在下一街此节点的有效范围中。':fixedHero?'指定手牌不在此决策节点的有效范围中。':'该节点没有正权重的可训练组合。');
      if(!advance)run=globalThis.crypto?.randomUUID?.()??String(Date.now());
      const applied={...cfg,...source.cfg};
      question={street:target,config:applied,startConfig:advance?prior.startConfig:applied,setup,node,hand,data:source,choice:null,revealed:false,drill:advance?prior.drill:preset?drillSnapshot(preset):null,customBoard:advance?prior.customBoard:!!fixed,customHero:advance?prior.customHero:!!fixedHero};
      // Advancing the current hand does not change where the next round starts.
      if(advance)trainerBoard=trainerHero='';
      else{street=target;nodeID=targetNode;}
    }catch(err){if(token===epoch){error=err.message;retainedQuestionAfterDraw=!!prior&&question===prior;}}
    finally{if(token===epoch){
      busy=false;
      if(!error&&question)extraSetup=activeSettings=false;
      if(error&&invalidField){extraSetup=true;if(question)activeSettings=true;}
      render();
      if(mode==='drill'&&error){
        const retry=trigger==='advance'?trainerAdvanceButton:trigger==='next'?trainerNextButton:trigger==='refresh'?trainerUseStudyButton:trainerStartButton;
        const field=invalidField&&body.querySelector('[aria-label="'+invalidField+'"]');
        (field||retry||trainerStartButton)?.focus?.();
      }else if(question&&!error)focusTrainerDecision();
    }}
  }
  function drawTree(){
    clearQuestion();
    const {node,solution,origin}=treeContext;
    const hand=weighted(node?.hands??[]);
    if(!hand){error='此下注树节点未被到达，不能抽题。';render();return;}
    run=globalThis.crypto?.randomUUID?.()??String(Date.now());
    const joint=origin?.kind==='custom-turn-river-v1';
    const cfg=origin?.config??solution.cfg;
    const config=joint?{...cfg,board:[cfg.board,origin.river].filter(Boolean).join(' '),
      pot:cfg.pot+origin.invested[0]+origin.invested[1],stack:node.stack}:cfg;
    question={street:joint?origin.street:'river',config,node,hand,data:solution,choice:null,revealed:false,tree:true,joint,origin};
    render();focusTrainerDecision();
  }
  function drawStudyOrigin(){
    clearQuestion();
    const {origin,node,solution}=studyContext;
    const hand=weighted(node.hands);
    if(!hand){error='此研究节点没有正权重的可训练组合。';render();return;}
    run=globalThis.crypto?.randomUUID?.()??String(Date.now());
    question={street:'river',config:origin.config,node,hand,data:solution,choice:null,revealed:false,origin};
    render();focusTrainerDecision();
  }
  function answer(i){
    if(!question||question.choice!==null||busy)return;
    const {hand,node,data}=question;
    const grade=gradePracticeChoice(node,hand,i);if(!grade)return;
    const {selected,options:choiceOptions,loss}=grade;
    question.choice={i,key:actionKey(node,i),loss,frequency:selected.frequency};
    question.revealed=feedback==='instant';
    const recorded={run,at:new Date().toISOString(),street:question.street,board:question.config.board,combo:hand.combo,node:node.title,action:node.actions[i],loss,frequency:question.choice.frequency,nashConv:data.nashConv,model:question.joint?jointModel:modelLabel(question.street),pot:question.config.pot,bet:question.config.bet,betSizes:question.config.betSizes,stack:question.config.stack,tree:question.tree??false,...(question.tree?{actionKey:question.choice.key}:{}),provenance:data.provenance,...(historyVersion(data.version)?{modelVersion:data.version}:{}),...(validIterations(data.iterations)?{modelIterations:data.iterations}:{}),actions:choiceOptions,...(question.origin?{studyOrigin:question.origin}:{}),...(question.drill?{drill:question.drill}:{})};
    question.choice.recorded=recorded;sessions.unshift(recorded);pendingHistory++;
    persistPracticeHistory();
    render();focusTrainerFeedback();
  }
  function persistPracticeHistory(){
    if(!pendingHistory||!openedHistory.readable)return;
    try{
      // Do not overwrite a newer snapshot observed after this page opened.
      if((localStorage.getItem(historyKey)??null)!==savedHistoryRaw){
        historyIssue='changed';return;
      }
      const raw=JSON.stringify(sessions);
      localStorage.setItem(historyKey,raw);
      savedHistoryRaw=raw;pendingHistory=0;historyIssue='';
    }catch{historyIssue='write';}
  }
  function historyNotice(scope){
    if(!historyIssue)return null;
    const box=e('div',null,'rw-p-warning');
    const problem=historyIssue==='unreadable'?'未能读取以前的训练记录，本页不会覆盖它们。'
      :historyIssue==='changed'?'浏览器里的训练记录已在别处变更，本页不会覆盖较新的版本。'
      :'暂时无法保存训练记录到浏览器。';
    const pending=pendingHistory?' '+pendingHistory+' 个新决策仅保留在此页，关闭或刷新前请先导出。':'';
    const fallback=pendingHistory&&scope==='sessions'?'「导出 JSON」包含本页已读及尚未保存的全部训练记录，不受筛选影响。':'';
    const message=e('p',problem+pending+fallback);message.setAttribute('role','alert');box.append(message);
    if(pendingHistory&&scope==='drill')box.append(btn('去训练记录导出',()=>{
      navigate('sessions');body.querySelector('[aria-label="导出 JSON"]')?.focus?.();
    }));
    if(pendingHistory&&scope==='sessions'&&historyIssue==='write'){
      const retry=btn('重试保存',()=>{
        persistPracticeHistory();render();
        const target=body.querySelector('[aria-label="'+(historyIssue==='write'?'重试保存训练记录':'导出 JSON')+'"]');
        target?.focus?.();
      });
      retry.setAttribute('aria-label','重试保存训练记录');box.append(retry);
    }
    return box;
  }
  function clearQuestion(){++epoch;busy=false;activeSettings=false;question=null;error='';retainedQuestionAfterDraw=false;}
  function setStreet(value){if(preset)return;treeContext=studyContext=null;streetPreference=true;street=value;trainerBoard=trainerHero='';clearQuestion();render();}
  function setNode(value){if(preset)return;treeContext=studyContext=null;nodeID=value;clearQuestion();render();}
  function releasePreset(){
    if(feedbackBeforePreset!==null)feedback=feedbackBeforePreset;
    feedbackBeforePreset=null;preset=null;
  }
  function leavePreset(){
    const needsNavigation=mode!=='drill';
    fromStudy();
    if(needsNavigation)navigate('drill');
    body.querySelector('[aria-label="起始街道"]')?.focus?.();
  }
  function usePreset(p){
    if(!drillId(p)){
      const identified={...p,id:newDrillId()};
      if(updatePresets(presets.map(x=>x===p?identified:x)))p=identified;
    }
    if(!preset)feedbackBeforePreset=feedback;
    trainerPresetFocus='start';
    treeContext=studyContext=null;trainerBoard=trainerHero='';preset=p;street=p.street;nodeID=p.nodeID;feedback=p.feedback;clearQuestion();navigate('drill');
  }
  function presetListEntry(){return presets.find(other=>sameDrill(other,preset));}
  function renderShelf(){
    trainerShelfCreateButton=null;
    const shelf=e('section',null,'rw-p-shelf');shelf.setAttribute('aria-label','训练预设');
    const tabs=e('div',null,'rw-p-shelf-tabs');
    for(const [id,label] of [['personal','My Drills']]){
      const control=label;
      const tab=btn(label,()=>{
        if(shelfTab===id)return;
        shelfTab=id;render();root.querySelector('[aria-label="'+control+'"]')?.focus?.();
      });
      tab.setAttribute('aria-label',control);
      tab.setAttribute('aria-pressed',String(shelfTab===id));tabs.append(tab);
    }
    const choices=e('div',null,'rw-p-shelf-body');
    {
      const records=presets.filter(p=>typeof p?.name==='string'&&p.name.trim()).map(p=>({p,tags:drillTags(p)}));
      if(records.length){
        const tagOptions=new Map();
        for(const {tags} of records)for(const label of tags){
          const key=drillTagKey(label);
          if(!tagOptions.has(key))tagOptions.set(key,label);
        }
        if(!tagOptions.has(shelfTag))shelfTag='';
        const filters=e('div',null,'rw-p-shelf-filters');
        const search=e('input');search.type='search';search.value=shelfQuery;search.maxLength=80;
        search.autocomplete='off';search.spellcheck=false;
        search.setAttribute('aria-label','搜索训练预设');search.setAttribute('aria-controls','rw-trainer-presets');
        const status=e('p',null,'rw-p-note');status.setAttribute('role','status');status.setAttribute('aria-atomic','true');
        const results=e('div',null,'rw-p-shelf-results');results.id='rw-trainer-presets';
        results.setAttribute('role','group');results.setAttribute('aria-label','匹配训练预设');
        const tag=option([['','全部标签'],...[...tagOptions].sort(([,a],[,b])=>a.localeCompare(b))],shelfTag,v=>{
          shelfTag=v;populate();
        },'训练预设标签');
        tag.setAttribute('aria-controls','rw-trainer-presets');
        const clear=btn('清除预设筛选',()=>{
          shelfQuery=shelfTag='';search.value=tag.value='';populate();search.focus();
        });
        function populate(){
          const term=drillTagKey(shelfQuery.trim());
          const matches=records.filter(({p,tags})=>(!shelfTag||tags.some(t=>drillTagKey(t)===shelfTag))
            &&(!term||drillTagKey(p.name).includes(term)||tags.some(t=>drillTagKey(t).includes(term))));
          const loadedHidden=preset&&records.some(({p})=>sameDrill(p,preset))&&!matches.some(({p})=>sameDrill(p,preset));
          status.textContent='匹配 '+matches.length+' / '+records.length+' 个预设。'
            +(loadedHidden?'当前已加载的预设仍在使用。':'');
          results.replaceChildren(...(matches.length?matches.map(({p})=>{
            const load=btn(p.name,()=>usePreset(p));
            load.setAttribute('aria-pressed',String(sameDrill(preset,p)));return load;
          }):[e('p','没有符合筛选的预设。','rw-p-note')]));
          clear.disabled=!shelfQuery&&!shelfTag;
        }
        search.oninput=()=>{shelfQuery=search.value;populate();};
        filters.append(wrap('按名称或标签搜索',search));
        if(tagOptions.size)filters.append(wrap('标签',tag));
        filters.append(clear);
        choices.append(filters,status,results);populate();
      }else choices.append(e('p','还没有保存的本地训练。','rw-p-note'));
      trainerShelfCreateButton=btn('创建自定义训练',()=>{
        if(busy)return;
        createPreset({renderNow:false,fromShelf:true});
        navigate('presets');
      },'rw-p-shelf-create');
      trainerShelfCreateButton.disabled=busy;
      choices.append(trainerShelfCreateButton);
    }
    shelf.append(e('h3','训练预设'),tabs,choices);return shelf;
  }
  function renderDrill(){
    trainerReviewButton=null;
    trainerDecisionFocus=trainerFeedbackFocus=null;
    trainerPresetEditButton=trainerStartButton=trainerAdvanceButton=trainerNextButton=trainerUseStudyButton=null;
    const title=e('h2','Trainer · 决策训练');
    const arena=e('section',null,'rw-p-arena'),configPanel=e('div',null,'rw-p-config');
    const stage=e('div',null,'rw-p-stage');
    stage.setAttribute('role','group');stage.setAttribute('aria-label','训练牌桌');
    configPanel.append(title,e('p',treeContext?.origin?.kind==='custom-turn-river-v1'?'只练习当前联合树的一个决策；不会模拟剩余行动或发牌。':'同一手牌可进入下一街的独立训练节点；不模拟对手行动、牌局线路、底池或筹码变化。','rw-p-note'));
    configPanel.append(e('h3','Starting spot · 起始局面'));
    const row=e('div',null,'rw-p-row');
    const q=question;
    arena.setAttribute('data-trainer-state',q?'playing':'setup');
    const fmt=[[ 'instant','作答后立即看'],['manual','手动揭示']];
    const inputs=[
      wrap('起始街道',option(order.map(s=>[s,showStreet(s)]),preset?.street??street,setStreet,'起始街道')),
      wrap('决策节点',option(Object.entries(nodeTitles),preset?.nodeID??nodeID,setNode,'决策节点')),
    ];
    for(const v of inputs){v.querySelector('select').disabled=busy||!!preset;row.append(v);}
    configPanel.append(row);
    const options=e('details',null,'rw-p-setup-options');options.open=extraSetup;options.ontoggle=()=>{extraSetup=options.open;};
    const extra=e('div',null,'rw-p-row');
    extra.append(wrap('反馈',option(fmt,feedback,val=>{if(preset)return;feedback=val;extraSetup=true;render();},'反馈方式')));
    extra.querySelector('select').disabled=busy||!!preset;
    const rng=e('input');rng.type='checkbox';rng.checked=showRng;
    const rngToggle=wrap('显示随机数（1–100）',rng);rngToggle.className='rw-p-rng-setting';
    rng.setAttribute('aria-describedby','trainer-rng-help');
    const rngHelp=e('p','每个决策最多生成一次，只用于练习混合策略，不影响 EV 评分。','rw-p-note');rngHelp.id='trainer-rng-help';
    const rngRoll=e('span',null,'rw-p-fact rw-p-rng-roll');rngRoll.setAttribute('role','status');
    const renderRoll=()=>{
      rngRoll.hidden=!q||!showRng;
      if(q&&showRng)rngRoll.textContent='随机数 '+(q.rngRoll??=trainingRoll());
    };
    rng.onchange=()=>{showRng=rng.checked;store(practiceRngKey,showRng);renderRoll();};
    renderRoll();extra.append(rngToggle);
    options.append(e('summary','All settings · 全部设置'),extra,rngHelp);
    const customHeroAvailable=!preset&&!treeContext&&!studyContext;
    const customBoardAvailable=customHeroAvailable&&nCards[street]>0;
    const saveSetupAllowed=()=>!busy&&!trainerBoard.trim()&&!trainerHero.trim()&&!q?.customBoard&&!q?.customHero;
    let saveSetup;
    if(customBoardAvailable){
      const input=e('input');input.type='text';input.value=trainerBoard;input.maxLength=80;
      input.autocomplete='off';input.spellcheck=false;input.disabled=busy;
      input.placeholder='As Kd 7c 4h 2s'.split(' ').slice(0,nCards[street]).join(' ');
      input.setAttribute('aria-label','指定公共牌');
      input.setAttribute('aria-describedby','trainer-board-help');
      const field=wrap('指定公共牌（可选）',input);field.className='rw-p-trainer-board';
      const hint=e('p','输入 '+nCards[street]+' 张不同的牌，留空沿用原出题方式。沿用当前范围和筹码，仅用于普通训练抽题，不会修改 Study 或预设。','rw-p-note');
      hint.id='trainer-board-help';
      input.oninput=()=>{trainerBoard=input.value;streetPreference=true;if(saveSetup)saveSetup.disabled=!saveSetupAllowed();};
      options.append(field,hint);
    }
    if(customHeroAvailable){
      const input=e('input');input.type='text';input.value=trainerHero;input.maxLength=24;
      input.autocomplete='off';input.spellcheck=false;input.disabled=busy;input.placeholder='As Kd';
      input.setAttribute('aria-label','指定手牌');input.setAttribute('aria-describedby','trainer-hero-help');
      const field=wrap('指定手牌（可选）',input);field.className='rw-p-trainer-board';
      const hint=e('p','输入两张具体的牌，留空按当前范围随机抽取。指定手牌必须在本节点可达，不改变模型或评分。','rw-p-note');
      hint.id='trainer-hero-help';
      input.oninput=()=>{trainerHero=input.value;streetPreference=true;if(saveSetup)saveSetup.disabled=!saveSetupAllowed();};
      options.append(field,hint);
    }
    if(!customHeroAvailable)options.append(e('p','此题源沿用预设或原求解，不能另行指定手牌。','rw-p-note'));
    if(treeContext)configPanel.append(e('p','当前题源：'+(treeContext.origin?.kind==='custom-turn-river-v1'?'转河联合求解':'自定义河牌下注树')+' / '+(treeContext.node?.title??'无效节点')+(treeContext.origin?' / '+treeContext.origin.nodeId:'')+'。按重新抽题会留在同一节点。','rw-p-note'),btn('返回普通训练',()=>fromStudy()));
    if(studyContext)configPanel.append(e('p','当前题源：Study 自定义河牌 / '+studyContext.node.title+'。重新抽题仍使用原解。','rw-p-note'),btn('返回普通训练',()=>fromStudy()));
    if(preset){
      const unload=btn('退出预设，跟随研究局面',leavePreset);
      const stored=presetListEntry();
      configPanel.append(e('p','已加载训练预设：'+preset.name+'。起始街道、节点和反馈由预设决定。退出预设会清空当前题目，不会删除训练记录。','rw-p-note'));
      if(!stored)configPanel.append(e('p','这个预设不在保存列表中；当前训练继续使用已加载的设置。','rw-p-note'));
      if(stored){
        trainerPresetEditButton=btn('编辑此预设',()=>{
          presetTab='personal';rearrangePresets=false;
          editPreset(stored,false,{fromTrainer:true,renderNow:false});navigate('presets');
        });
        trainerPresetEditButton.disabled=busy;
        const controls=e('div',null,'rw-p-row rw-p-loaded-preset-actions');controls.append(trainerPresetEditButton,unload);configPanel.append(controls);
      }else configPanel.append(unload);
    }
    const table=e('div',null,'rw-p-trainer-felt');
    const b=q?cards(q.config.board).map(i=>deck[i]):[];
    const pot=q?q.config.pot+(q.tree&&!q.joint?(q.node.invested??[]).reduce((a,b)=>a+b,0):0):null;
    const actor=q?.node.actor;
    const heroIP=actor===0||actor===1?actor===1:(q?.node.id??nodeID).startsWith('ip');
    function seat(role,position,label,hand){
      const el=e('div',null,'rw-p-trainer-seat');el.setAttribute('data-seat',role);
      if(role==='hero'&&q&&!q.choice&&!busy)el.setAttribute('data-turn','true');
      el.append(hand,e('span',position,'rw-p-seat-role'),e('span',label,'rw-p-seat-label'));
      return el;
    }
    const center=e('div',null,'rw-p-trainer-center');
    center.append(
      e('strong',q?'底池 '+Number(pot.toFixed(8))+' BB':'点击开始出题','rw-p-trainer-pot'),
      boxCards(b,5-b.length),
      e('span',q?(q.joint?'本街起始':q.tree?'起始':'')+'有效筹码 '+q.config.stack+' BB':'公共牌','rw-p-trainer-stack')
    );
    // Trainer samples the hero only; a facedown opponent is never a sampled card pair.
    table.append(seat('opponent',heroIP?'OOP':'IP','对手 · 底牌隐藏',boxCards([],2)),center,
      seat('hero',heroIP?'IP':'OOP',q?'你的手牌 · '+q.node.title:'你的手牌',q?boxCards(cards(q.hand.combo).map(i=>deck[i])):boxCards([],2)));
    if(q){
      const context=e('div',null,'rw-p-trainer-context');
      context.setAttribute('role','group');context.setAttribute('aria-label','当前决策');
      context.append(e('strong',showStreet(q.street)));
      const path=q.origin?.path??[];
      if(path.length){
        const trail=e('ol',null,'rw-p-trainer-trail');
        trail.setAttribute('role','list');trail.setAttribute('aria-label','原求解行动轨迹');
        const nodes=new Map(q.data.nodes.map(n=>[n.id,n]));
        let parent=q.data.root??'r';
        for(const action of path){
          const node=nodes.get(parent);parent=action.child;
          const [type,size]=action.key.split(':');
          const title=({check:'过牌',fold:'弃牌',call:'跟注',bet:'下注',raise:'加注到',deal:'发牌'})[type];
          if(!title)continue;
          const pos=node?.actor===0?'OOP ':node?.actor===1?'IP ':'';
          const card=type==='deal'?action.card:null;
          const amount=size??(type==='call'&&action.amount>0?String(action.amount):'');
          const text=card?'发河牌 '+card[0]+({s:'♠',h:'♥',d:'♦',c:'♣'}[card[1]]??''):
            pos+title+(amount?' '+amount+' BB':'');
          const item=e('li',text);item.setAttribute('data-kind',type);trail.append(item);
        }
        context.append(trail);
      }
      context.append(e('span','当前节点：'+q.node.title));
      stage.append(context);
    }
    stage.append(table);
    if(q){
      const acts=e('div',null,'rw-p-action-bar');
      acts.setAttribute('role','group');acts.setAttribute('aria-label','决策选项');
      q.node.actions.forEach((label,i)=>{
        const choice=btn(label,()=>answer(i),q.choice?.i===i?'active':'');
        const key=actionKey(q.node,i).split(':',1)[0];
        const aggressive=['raise','bet','allin','all-in','jam'].includes(key)||/全下|all[ -]?in/i.test(label);
        choice.setAttribute('data-action-tone',key==='fold'?'fold':['check','call'].includes(key)?'passive':aggressive?'aggressive':'other');
        choice.disabled=q.choice!==null||busy;if(!choice.disabled&&!trainerDecisionFocus)trainerDecisionFocus=choice;acts.append(choice);
      });
      if(!q.choice&&!busy&&acts.children.length>1){
        const help=e('span','决策按钮：← / → 移动焦点，Enter 或空格确认。','rw-p-note');
        help.id='trainer-decision-keyboard-help';
        acts.setAttribute('aria-describedby',help.id);
        acts.onkeydown=event=>{
          if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
          const buttons=[...acts.children].filter(button=>!button.disabled);
          const here=buttons.indexOf(event.target);
          if(here<0)return;
          const rtl=acts.closest?.('[dir]')?.getAttribute('dir')==='rtl';
          let next;
          switch(event.key){
          case 'Home':next=0;break;
          case 'End':next=buttons.length-1;break;
          case 'ArrowLeft':next=Math.max(0,Math.min(buttons.length-1,here+(rtl?1:-1)));break;
          case 'ArrowRight':next=Math.max(0,Math.min(buttons.length-1,here+(rtl?-1:1)));break;
          default:return;
          }
          event.preventDefault();
          if(next!==here)buttons[next]?.focus?.();
        };
        stage.append(acts,help);
      }else stage.append(acts);
      const active=e('div',null,'rw-p-row');
      active.append(e('span',showStreet(q.street),'rw-p-fact'),e('span',(q.joint?jointModel:q.tree?'多尺寸河牌 CFR':modelLabel(q.street)),'rw-p-fact'));
      if(q.joint||q.street==='river')active.append(e('span','NashConv '+ev(q.data.nashConv)+' · '+q.data.iterations+' 次','rw-p-fact'));
      if(!q.joint&&q.street!=='river')active.append(e('span','频率与 EV 是启发式参考，不代表均衡','rw-p-warning'));
      if(q.choice){
        const feedbackPanel=e('section',null,'rw-p-trainer-feedback');
        feedbackPanel.setAttribute('aria-label','本题反馈');
        feedbackPanel.setAttribute('aria-busy',String(busy));
        const result=e('div',null,'rw-p-trainer-review');result.setAttribute('role','status');
        const chosen=q.node.actions[q.choice.i];
        const choiceText='已选 '+chosen;
        if(q.revealed){
          const dif=q.choice.loss===null?'此模型没有可比 EV。':(q.joint||q.street==='river'?'模型 EV 损失：':'近似 EV 差：')+ev(q.choice.loss);
          result.append(e('strong',choiceText+' · '+dif));
          const data=e('table',null,'rw-p-trainer-review-data');
          data.setAttribute('aria-label','动作频率与 EV');
          const head=e('thead'),headRow=e('tr');
          for(const heading of ['动作','频率','EV']){const th=e('th',heading);th.setAttribute('scope','col');headRow.append(th);}
          head.append(headRow);data.append(head);
          const rows=e('tbody');
          practiceOptions(q.node,q.hand).forEach((action,i)=>{
            const tr=e('tr'),th=e('th',action.label+(i===q.choice.i?'（已选）':''));
            th.setAttribute('scope','row');
            if(i===q.choice.i)tr.setAttribute('data-selected','true');
            tr.append(th,e('td',pct(action.frequency)),e('td',ev(action.value)));rows.append(tr);
          });
          data.append(rows);result.append(data);
        }else result.append(e('strong',choiceText));
        if(q.choice.key==='fold')result.append(e('p','弃牌后本练习结束。','rw-p-note'));
        feedbackPanel.append(result);
        const footer=e('div',null,'rw-p-trainer-continue');
        const canAdvance=!q.tree&&q.choice.key!=='fold'&&q.street!=='river';
        if(!q.revealed){
          const reveal=btn('显示参考答案',()=>{question.revealed=true;render();focusTrainerFeedback();},'rw-cta');
          reveal.disabled=busy;footer.append(reveal);
          if(!busy)trainerFeedbackFocus=reveal;
        }
        if(canAdvance){
          const nextStreet=btn('下一街：'+showStreet(order[order.indexOf(q.street)+1]),()=>draw({advance:true}));
          nextStreet.disabled=busy;trainerAdvanceButton=nextStreet;footer.append(nextStreet);
        }
        const next=btn(busy?'求解中…':'下一题',()=>draw({trigger:'next'}),q.revealed?'rw-cta':'');
        next.disabled=busy;trainerNextButton=next;footer.append(next);
        if(q.revealed&&q.choice.recorded){
          trainerReviewButton=btn('回看本次决策',()=>{
            if(busy||question!==q)return;
            trainerReview=q.choice.recorded;trainerReviewFocus=true;
            activeHand=null;activeDecision=0;navigate('hands');
          });
          trainerReviewButton.disabled=busy;footer.append(trainerReviewButton);
        }
        if(q.revealed&&!busy)trainerFeedbackFocus=next;
        feedbackPanel.append(footer);
        stage.append(feedbackPanel);
      }
      active.append(rngRoll);stage.append(active);
    }
    const actions=e('div',null,'rw-p-row rw-p-setup-actions');
    const start=btn(busy?'求解中…':q?'重新抽题':'抽一题',()=>draw(),'rw-cta');start.disabled=busy;trainerStartButton=start;
    if(!q)actions.append(start);
    const settingsActions=q?e('div',null,'rw-p-row rw-p-setup-actions'):actions;
    if(!treeContext&&!studyContext){
      saveSetup=btn('保存当前训练设置',()=>{createPreset({renderNow:false});navigate('presets');});
      saveSetup.disabled=!saveSetupAllowed();settingsActions.append(saveSetup);
      if(q&&!preset){
        trainerUseStudyButton=btn('用当前 Study 参数重新抽题',()=>draw({useCurrentStudy:true,trigger:'refresh'}));
        trainerUseStudyButton.disabled=busy;
        settingsActions.append(e('p','后续题目沿用本轮的底池、范围和下注参数；切换 Study 不会自动改变它们。','rw-p-note'),trainerUseStudyButton);
      }
      if(customHeroAvailable||q?.customBoard||q?.customHero)settingsActions.append(e('p','指定公共牌或手牌仅用于当前练习。要保存常规设置，请清空后重新抽题。','rw-p-note'));
    }
    if(q){
      const rail=e('div',null,'rw-p-trainer-tools');
      rail.setAttribute('role','group');rail.setAttribute('aria-label','当前决策工具');
      const panel=e('div',null,'rw-p-active-settings');
      panel.id='trainer-active-settings';panel.hidden=!activeSettings;
      panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','trainer-active-settings-title');
      const panelTitle=e('h3','当前训练设置');
      panelTitle.id='trainer-active-settings-title';panelTitle.tabIndex=-1;
      const close=btn('关闭训练设置',()=>showSettings(false),'rw-p-settings-close');
      panel.append(panelTitle,configPanel,options,settingsActions,close);
      const icon=(button,glyph,label)=>{
        button.className='rw-p-icon';button.title=label;button.setAttribute('aria-label',label);
        button.setAttribute('data-glyph',glyph);
        button.textContent='';button.append(e('span',label,'rw-p-icon-text'));
        return button;
      };
      const toggle=icon(btn('训练设置',()=>showSettings(!activeSettings)),'⚙','训练设置');
      toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded',String(activeSettings));
      function showSettings(open){
        activeSettings=open;panel.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
        const target=open?panelTitle:toggle;
        target.focus?.({preventScroll:true});
        target.scrollIntoView?.({block:'nearest',inline:'nearest'});
      }
      panel.onkeydown=event=>{
        // Closed/native selects may consume Escape for their own popup.
        if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.target?.tagName==='SELECT')return;
        event.preventDefault();event.stopPropagation();showSettings(false);
      };
      rail.append(icon(start,'↻',busy?'求解中…':'重新抽题'),toggle);
      arena.append(rail);
      if(actions.children.length)stage.append(actions);
      stage.append(panel);
    }else stage.append(configPanel,options,actions);
    arena.append(stage);body.append(arena);
  }
  function updatePresets(updated){
    if(!store(presetKey,updated)){error='浏览器存储不可用，未保存更改。';return false;}
    presets=updated;error='';return true;
  }
  let orderUndo=null,orderFocus=null,orderNotice='';
  function createPreset({renderNow=true,fromShelf=false}={}){
    const temporaryCards=!!(trainerBoard.trim()||trainerHero.trim()||question?.customBoard||question?.customHero);
    const ordinary=!question?.tree&&!question?.origin;
    // A drill created outside the Trainer settings cannot pin a one-off hand or board.
    const config=preset?.config??(ordinary?(temporaryCards?question?.setup?.base:question?.startConfig):null)??currentOptions().base;
    drillImport=null;drillNotice='';
    presetTab='personal';drillStatsPreset=null;rearrangePresets=false;presetEditorFocus=true;presetDraft={source:null,kind:'create',fromShelf,temporaryCards:temporaryCards&&ordinary&&!preset,data:{name:'',street:preset?.street??street,nodeID:preset?.nodeID??nodeID,feedback,config:structuredClone(config)}};
    presetDelete=null;error='';if(renderNow)render();
  }
  function editPreset(p,copy,{fromTrainer=false,renderNow=true}={}){
    const draft=structuredClone(p);
    if(copy){
      for(let i=1;;i++){
        const suffix=i===1?'（副本）':`（副本 ${i}）`;
        draft.name=p.name.slice(0,48-suffix.length)+suffix;
        if(!presets.some(other=>other.name===draft.name))break;
      }
    }
    presetDelete=drillImport=drillStatsPreset=null;presetEditorFocus=true;presetDraft={source:p.name,kind:copy?'copy':'edit',data:draft,fromTrainer};
    error='';if(renderNow)render();
  }
  function movePreset(p,delta){
    const index=presets.indexOf(p), next=index+delta;
    if(index<0||next<0||next>=presets.length)return;
    const before=presets,updated=presets.slice();[updated[index],updated[next]]=[updated[next],updated[index]];
    if(updatePresets(updated)){
      orderUndo={before,updated,p,delta,index};
      orderNotice=p.name+' 已移至第 '+(next+1)+' / '+presets.length+' 位。';
    }
    orderFocus={p,delta};render();
  }
  function undoPresetMove(){
    if(!orderUndo||orderUndo.updated!==presets)return;
    const {before,p,delta,index}=orderUndo;
    if(updatePresets(before)){
      orderUndo=null;
      orderNotice='已撤销移动，'+p.name+' 回到第 '+(index+1)+' / '+presets.length+' 位。';
      orderFocus={p,delta};
    }else orderFocus='undo';
    render();
  }
  function renderPresetEditor(){
    const {source,kind,data,fromTrainer,fromShelf,temporaryCards}=presetDraft;
    const title={create:'新建训练',copy:'复制预设',edit:'编辑预设'}[kind];
    const editor=e('section',null,'rw-p-presets-editor');editor.setAttribute('aria-label',title);
    const name=e('input');name.type='text';name.maxLength=48;name.value=data.name;
    name.oninput=()=>{data.name=name.value;};
    editor.append(e('h3',title),e('p',kind==='create'?'从当前训练设置创建本地预设。':'保留源预设的局面参数；修改预设不会更新过去的训练记录。','rw-p-note'));
    const tags=e('input');tags.type='text';tags.maxLength=256;
    tags.value=Array.isArray(data.tags)?data.tags.join(', '):(data.tags??'');
    tags.setAttribute('aria-label','训练标签');
    tags.setAttribute('aria-describedby','rw-drill-tag-note');
    tags.oninput=()=>{data.tags=tags.value;};
    const row=e('div',null,'rw-p-presets-fields');
    row.append(wrap('预设名称',name),
      wrap('起始街道',option(order.map(s=>[s,showStreet(s)]),data.street,value=>{data.street=value;},'预设起始街道')),
      wrap('决策节点',option(Object.entries(nodeTitles),data.nodeID,value=>{data.nodeID=value;},'预设决策节点')),
      wrap('反馈',option([['instant','立即反馈'],['manual','手动揭示']],data.feedback,value=>{data.feedback=value;},'预设反馈')),
      wrap('标签',tags));
    const tagNote=e('p','用逗号或分号分隔，例如「河牌, 3-bet」；标签仅保存在本机，不随预设导出。','rw-p-note');
    tagNote.id='rw-drill-tag-note';
    function cancel(){
      if(fromTrainer||fromShelf){presetDraft=null;error='';trainerPresetFocus=fromShelf?'shelf-create':'edit';navigate('drill');return;}
      presetReturnFocus={name:source,action:kind};
      presetDraft=null;error='';render();
    }
    editor.onkeydown=ev=>{if(ev.key==='Escape'&&!ev.isComposing){ev.preventDefault();ev.stopPropagation();cancel();}};
    function save(){
      const nextName=name.value.trim(), isNew=kind!=='edit';
      if(!nextName||nextName.length>48){error='请输入 1 到 48 个字符的预设名称。';presetEditorFocus=true;render();return;}
      if(presets.some(p=>p.name===nextName&&(isNew||p.name!==source))){error='已有同名预设，请换一个名称。';presetEditorFocus=true;render();return;}
      if(isNew&&presets.length>=drillPresetLimit){error='已达 24 个预设上限，未创建预设。';presetEditorFocus=true;render();return;}
      let parsedTags;
      try{parsedTags=normalizeDrillTags(tags.value.split(/[，,;；]/),{strict:true});}
      catch(err){error=err.message;render();body.querySelector?.('[aria-label="训练标签"]')?.focus();return;}
      const {tags:discard,...recipe}=data;
      const next={...recipe,name:nextName,id:isNew?newDrillId():drillId(data)??newDrillId(),...(parsedTags.length?{tags:parsedTags}:{})};
      const updated=isNew?[...presets,next]:presets.map(p=>p.name===source?next:p);
      if(!updatePresets(updated)){presetEditorFocus=true;render();return;}
      if(fromTrainer){presetDraft=null;trainerPresetFocus='start';usePreset(next);return;}
      if(presetFilter!=='all'&&presetFilter!==next.street)presetFilter='all';
      if(!drillMatchesTags(next,taggedDrills,drillTagMode))taggedDrills.clear();
      presetReturnFocus={name:nextName,action:'launch'};presetDraft=null;render();
    }
    name.onkeydown=ev=>{if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();save();}};
    const actions=e('div',null,'rw-p-row');
    actions.append(btn({create:'保存训练',copy:'保存副本',edit:'保存修改'}[kind],save,'rw-cta'),
      btn('取消',cancel));
    if(fromTrainer)editor.append(e('p','保存后返回训练并清空旧题，已作答记录不受影响。取消则回到原训练。','rw-p-note'));
    if(temporaryCards)editor.append(e('p','临时指定的公共牌和手牌不写入预设；新预设使用训练原有的基础局面。','rw-p-note'));
    if(fromShelf)editor.append(e('p','保存后可从本地训练列表打开新预设；保存本身不会结束当前题目。','rw-p-note'));
    editor.append(row,tagNote,actions);return {editor,name};
  }
  function renderDrillImport(){
    const entry=drillImport;
    const editor=e('section',null,'rw-p-presets-editor rw-p-presets-port');
    editor.setAttribute('aria-label','导入本地训练预设');
    const text=e('textarea');text.value=entry.text;text.rows=5;text.maxLength=drillFileLimit;
    const file=e('input');file.type='file';file.accept='.json,application/json';
    text.setAttribute('aria-label','或粘贴预设 JSON');file.setAttribute('aria-label','本地 JSON 文件');
    const status=e('p',entry.error??'','rw-p-note');status.setAttribute('role','status');
    const report=message=>{status.textContent=entry.error=message;};
    const cancel=()=>{drillImport=null;drillImportFocus='open';render();};
    editor.onkeydown=event=>{if(event.key==='Escape'&&!event.isComposing){event.preventDefault();event.stopPropagation();cancel();}};
    let revision=0, reading=false;
    const view=entry.view={};
    function currentRead(token){return token===revision&&drillImport===entry&&entry.view===view;}
    const apply=btn('添加训练预设',()=>{
      if(reading)return;
      try{
        let live;
        try{
          live=JSON.parse(localStorage.getItem(presetKey)??'[]');
          if(!Array.isArray(live)||live.some(p=>!p||typeof p.name!=='string'))throw Error();
        }catch{throw Error('无法读取现有预设，未添加或覆盖任何内容。');}
        const {added,duplicates,sameName,noRoom}=prepareDrillImport(text.value,live);
        if(added.length&&!updatePresets([...live,...added.map(p=>({...p,id:newDrillId()}))])){report(error);return;}
        if(!added.length)presets=live;
        error='';
        drillNotice='添加 '+added.length+' 个；跳过 '+duplicates+' 个重复内容、'+sameName+' 个同名、'+noRoom+' 个超出容量。';
        if(added.length)presetFilter='all';
        drillImport=null;drillImportFocus='open';render();
      }catch(err){report(err.message);}
    },'rw-cta');
    text.oninput=()=>{entry.text=text.value;revision++;reading=apply.disabled=false;report('');};
    file.onchange=async()=>{
      const selected=file.files?.[0];
      if(!selected)return;
      const token=++revision;
      text.value=entry.text='';
      if(selected.size>drillFileLimit){reading=apply.disabled=false;report('JSON 文件超过 96 KiB。');return;}
      reading=apply.disabled=true;report('正在读取本地文件…');
      try{
        const json=await selected.text();
        if(!currentRead(token))return;
        text.value=entry.text=json;report('已读取文件，尚未添加预设。');
      }catch{if(currentRead(token))report('无法读取本地 JSON 文件。');}
      finally{if(currentRead(token))reading=apply.disabled=false;}
    };
    const buttons=e('div',null,'rw-p-row');buttons.append(apply,btn('取消导入',cancel));
    editor.append(e('h3','导入本地训练预设'),e('p','只接收 River Workbench 导出的 v1 JSON。添加时跳过重复或同名项，不覆盖已有预设。','rw-p-note'),
      wrap('本地 JSON 文件',file),wrap('或粘贴预设 JSON',text),buttons,status);
    return {editor,text};
  }
  function renderPresets(){
    const header=e('header',null,'rw-p-presets-header');
    const headerActions=e('div',null,'rw-p-row');
    function iconButton(label,cb,classes){
      const control=btn('',cb,'rw-p-presets-icon '+classes);
      control.setAttribute('aria-label',label);control.title=label;
      control.append(e('span',label));return control;
    }
    const importing=iconButton('Import drill · 导入',()=>{
      presetTab='personal';presetDraft=presetDelete=drillStatsPreset=null;rearrangePresets=false;error=drillNotice='';
      drillImport={text:'',error:''};drillImportFocus='text';render();
    },'rw-p-presets-import');
    importing.setAttribute('aria-expanded',String(Boolean(drillImport)));
    const create=iconButton('Create new Drill · 新建',()=>{drillImport=null;drillNotice='';createPreset();},'rw-cta rw-p-presets-create');
    const exporting=btn('导出本地预设',()=>{
      try{
        const json=writeDrillPresets(presets);
        const a=e('a'),url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
        a.href=url;a.download='river-workbench-drill-presets-v1.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
        drillNotice='已生成本地预设 JSON，不含历史、评分或牌谱。';error='';
      }catch(err){error=err.message;drillNotice='';}
      drillImportFocus='export';render();
    });
    exporting.disabled=presets.length===0;
    headerActions.append(create,importing,exporting);
    const returnFocus=presetReturnFocus;presetReturnFocus=null;let targetFocus=create,studioHeading=null;
    header.append(e('h2','Drills'),headerActions);
    const bar=e('div',null,'rw-p-presets-bar');
    const tabs=e('div',null,'rw-p-row');tabs.setAttribute('aria-label','训练预设来源');
    const sources=[['personal','My Drills']];
    for(const [id,label] of sources){
      const tab=btn(label,()=>{presetTab=id;presetDraft=presetDelete=drillImport=drillStatsPreset=null;rearrangePresets=false;error=drillNotice='';render();});
      tab.setAttribute('aria-pressed',String(presetTab===id));tabs.append(tab);
    }
    let tagFilters,restoreTagFocus,arrange,undo,positionFocus;
    const moveFocus=orderFocus;orderFocus=null;
    {
      const available=new Map();
      for(const p of presets)for(const tag of drillTags(p)){
        const key=drillTagKey(tag);
        if(!available.has(key))available.set(key,tag);
      }
      taggedDrills=new Set([...taggedDrills].filter(key=>available.has(key)));
      if(available.size){
        tagFilters=e('fieldset',null,'rw-p-drill-tag-filters');
        tagFilters.append(e('legend','按训练标签筛选'));
        const choices=e('div',null,'rw-p-drill-tag-choices');
        const pattern=option([['any','任一标签 (Any)'],['all','全部标签 (All)']],drillTagMode,value=>{
          drillTagMode=value;
          changeFilters('mode');
        },'训练标签匹配方式');
        const targets=new Map([['mode',pattern]]);
        const clear=btn('清除标签筛选',()=>{taggedDrills.clear();changeFilters('mode');});
        clear.disabled=!taggedDrills.size;
        const scope=wrap('匹配方式',pattern);
        tagFilters.append(scope,choices,clear);
        for(const [key,label] of available){
          const box=e('input');box.type='checkbox';box.checked=taggedDrills.has(key);
          box.setAttribute('aria-label','筛选标签 '+label);
          box.onchange=()=>{
            if(box.checked)taggedDrills.add(key);else taggedDrills.delete(key);
            changeFilters('tag:'+key);
          };
          targets.set('tag:'+key,box);
          choices.append(wrap(label,box));
        }
        const restore=tagFilterFocus;
        tagFilterFocus=null;
        if(restore)restoreTagFocus=()=>targets.get(restore)?.focus?.();
        function changeFilters(target){
          tagFilterFocus=target;rearrangePresets=false;presetDelete=drillStatsPreset=null;render();
        }
      }
      arrange=btn(rearrangePresets?'完成排序':'Rearrange · 排序',()=>{
        rearrangePresets=!rearrangePresets;presetDraft=presetDelete=drillStatsPreset=null;
        orderUndo=null;orderNotice='';orderFocus='arrange';error='';render();
      },'rw-p-presets-arrange');
      arrange.setAttribute('aria-pressed',String(rearrangePresets));arrange.disabled=presets.length<2||presetFilter!=='all'||taggedDrills.size>0;
      const filters=e('div',null,'rw-p-row');
      filters.append(wrap('类型',option([['all','全部'],...order.map(s=>[s,showStreet(s)])],presetFilter,val=>{presetFilter=val;rearrangePresets=false;presetDelete=drillStatsPreset=null;render();},'训练预设类型')));
      bar.append(filters,tabs,arrange);
    }
    body.append(header,bar);
    if(tagFilters){body.append(tagFilters);restoreTagFocus?.();}
    if(rearrangePresets&&arrange){
      const ordering=e('div',null,'rw-p-row');
      undo=btn('撤销上次移动',undoPresetMove);
      undo.disabled=!orderUndo||orderUndo.updated!==presets;
      const position=e('p',orderNotice||'使用上移或下移调整训练顺序，成功后立即保存在本机。','rw-p-note');
      position.setAttribute('role','status');
      ordering.append(undo,position);body.append(ordering);
    }
    if(drillNotice){const note=e('p',drillNotice,'rw-p-note');note.setAttribute('role','status');body.append(note);}
    if(drillImport){
      const {editor,text}=renderDrillImport();body.append(editor);
      if(drillImportFocus==='text')text.focus?.();
    }else if(drillImportFocus==='open')importing.focus?.();
    if(drillImportFocus==='export')exporting.focus?.();
    drillImportFocus='';
    if(presetDraft){
      const {editor,name}=renderPresetEditor();
      body.append(editor);
      if(presetEditorFocus){presetEditorFocus=false;name.focus?.();}
    }
    if(drillStatsPreset){
      const selected=presets.find(p=>sameDrill(p,drillStatsPreset))??drillStatsPreset;
      const info=summarizeDrillPerformance(sessions,selected);
      const panel=e('section',null,'rw-p-presets-editor');panel.id='rw-drill-statistics';
      const heading=e('h3',selected.name+' · 训练统计');heading.id='rw-drill-statistics-heading';heading.tabIndex=-1;
      const close=()=>{
        drillStatsPreset=null;
        presetReturnFocus={name:selected.name,action:'stats'};
        render();
      };
      studioHeading=heading;
      panel.setAttribute('aria-labelledby',heading.id);
      panel.onkeydown=event=>{if(event.key==='Escape'&&!event.isComposing){event.preventDefault();event.stopPropagation();close();}};
      panel.append(heading,btn('关闭训练统计',close));
      if(!info.rows.length)panel.append(e('p','这个预设还没有可归属的本地记录。旧版记录没有稳定标识，继续保留在 Sessions，但不按名称归入此预设。','rw-p-note'));
      else {
        const numbers=e('p',info.rounds+' 轮 · '+info.rows.length+' 个决策 · '+info.unscored.count+' 个未评分／未分类','rw-p-note');
        numbers.setAttribute('role','status');
        panel.append(numbers,dataTable(['评分来源','决策数','合计','平均每个已评分决策'],[
          ['CFR 模型损失',info.cfr.count,ev(info.cfr.count?info.cfr.total:null),ev(info.cfr.count?info.cfr.total/info.cfr.count:null)],
          ['启发式近似差',info.approx.count,ev(info.approx.count?info.approx.total:null),ev(info.approx.count?info.approx.total/info.approx.count:null)]
        ]),e('p','统计本页全部本地训练记录中与此预设标识绑定的决策；不同评分来源分开计算。','rw-p-note'));
      }
      body.append(panel);
    }
    if(!presets.length){
      const empty=e('div',null,'rw-p-presets-empty');
      empty.append(e('h3','还没有保存的训练'),e('p','新建后可在这里编辑、排序或打开预设。','rw-p-note'));
      body.append(empty);
    }
    const shown=presets.filter(p=>(presetFilter==='all'||presetFilter===p.street)&&drillMatchesTags(p,taggedDrills,drillTagMode));
    if(taggedDrills.size){
      const tagStatus=e('p',shown.length?'符合筛选的训练：'+shown.length+' 个。':'没有符合标签和类型的训练。','rw-p-note');
      tagStatus.setAttribute('role','status');body.append(tagStatus);
    }else if(!shown.length&&presets.length)body.append(e('p','当前类型没有训练。','rw-p-presets-empty'));
    if(shown.length){
      const list=e('section',null,'rw-p-presets-list');list.setAttribute('aria-label','本地训练列表');
      list.append(dataTable(['预设','街道','节点','反馈','操作'],shown.map(p=>{
        const cell=e('div',null,'rw-p-row rw-p-presets-actions');
        if(rearrangePresets){
          const index=presets.indexOf(p);
          const up=btn('上移',()=>movePreset(p,-1)),down=btn('下移',()=>movePreset(p,1));
          up.disabled=index===0;down.disabled=index===presets.length-1;
          up.setAttribute('aria-label','上移 '+p.name);down.setAttribute('aria-label','下移 '+p.name);
          if(moveFocus?.p===p){
            const [wanted,fallback]=moveFocus.delta<0?[up,down]:[down,up];
            positionFocus=!wanted.disabled?wanted:!fallback.disabled?fallback:arrange;
          }
          cell.append(up,down);
        }else if(presetDelete===p.name){
          const loaded=sameDrill(preset,p);
          if(loaded)cell.append(e('small','仅删除保存的预设，不会中断 Trainer 中已加载的训练。','rw-p-note'));
          cell.append(btn('确认删除',()=>{
            if(updatePresets(presets.filter(x=>x!==p))){
              if(presetDraft?.source===p.name)presetDraft=null;
              presetDelete=null;
              drillNotice=loaded?'已删除保存的预设；Trainer 中已加载的训练和作答不变。':'已删除保存的预设；历史决策不变。';
              presetReturnFocus={action:'deleted'};
            }
            render();
          }),btn('取消删除',()=>{presetDelete=null;error='';render();}));
        }else{
          const launch=btn('使用',()=>usePreset(p),'rw-cta');launch.setAttribute('aria-label','打开训练 '+p.name);
          const edit=btn('编辑',()=>editPreset(p,false)),copy=btn('复制',()=>editPreset(p,true));
          edit.setAttribute('aria-label','编辑 '+p.name);copy.setAttribute('aria-label','复制 '+p.name);
          const stats=btn('统计',()=>{presetDraft=null;drillStatsPreset=p;render();});
          stats.setAttribute('aria-label','查看训练统计 '+p.name);
          const expanded=sameDrill(p,drillStatsPreset);
          if(expanded)stats.setAttribute('aria-controls','rw-drill-statistics');
          stats.setAttribute('aria-expanded',String(expanded));
          if(returnFocus?.name===p.name)targetFocus={launch,edit,copy,stats}[returnFocus.action]??create;
          cell.append(launch,stats,edit,copy,btn('删除',()=>{presetDelete=p.name;drillStatsPreset=null;error=drillNotice='';render();}));
        }
        const tags=drillTags(p);
        const label=tags.length?e('div',p.name):p.name;
        if(tags.length)label.append(e('small','标签：'+tags.join(' · '),'rw-p-drill-tag-list'));
        return [label,showStreet(p.street),nodeTitles[p.nodeID]??p.nodeID,p.feedback==='manual'?'手动揭示':'立即反馈',cell];
      }),{narrowCards:true,firstLabel:false}));body.append(list);
    }
    if(moveFocus==='arrange')arrange?.focus?.();
    else if(moveFocus==='undo')undo?.focus?.();
    else if(positionFocus)positionFocus.focus?.();
    else if(returnFocus?.action==='deleted'&&preset&&!presetListEntry()){
      const resume=emptyTrainerLink();body.append(resume);resume.focus?.();
    }
    else if(returnFocus)targetFocus.focus?.();
    else if(studioHeading&&!presetDraft&&!drillImport)studioHeading.focus?.();
    if(preset)body.append(btn('不使用预设，跟随研究局面',leavePreset));
  }
  function emptyTrainerLink(){
    return btn(question?'继续决策训练':'前往决策训练',()=>{
      trainerPresetFocus='resume';navigate('drill');
    },'rw-p-empty-next');
  }
  function renderSessions(){
    const title=e('h2','训练记录');title.tabIndex=-1;
    body.append(title,e('p','按本机训练轮次展开并回看决策；连贯训练会话在上方的独立历史中。','rw-p-note'));
    const storageNotice=historyNotice('sessions');if(storageNotice)body.append(storageNotice);
    const controls=e('div',null,'rw-p-row rw-p-session-filters');
    function select(label,accessible,items,selected,assign){
      const control=option(items,selected,value=>{assign(value);sessionPage=0;render();findControl(accessible)?.focus?.();},accessible);
      return wrap(label,control);
    }
    function findControl(label){return body.querySelector('[aria-label="'+label+'"]');}
    const rated=btn('已评分偏差 > 0.05 BB',()=>{ratedOnly=!ratedOnly;sessionPage=0;render();findControl('训练记录 EV 筛选')?.focus?.();});
    rated.disabled=sessionScore==='unscored';
    rated.setAttribute('aria-label','训练记录 EV 筛选');rated.setAttribute('aria-pressed',String(ratedOnly));
    const download=btn('导出 JSON',()=>{
      const a=e('a'),url=URL.createObjectURL(new Blob([JSON.stringify(sessions,null,2)],{type:'application/json'}));a.href=url;a.download='river-workbench-drills.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
    });download.disabled=sessions.length===0;download.setAttribute('aria-label','导出 JSON');
    const restorePanel=e('details',null,'rw-p-panel');
    restorePanel.append(e('summary','恢复训练记录 JSON'),e('p','选择或粘贴本应用导出的决策训练记录。每份最多 5 MB、10,000 条；较大的导出文件可复制后拆成多个完整 JSON 数组。只追加缺少的记录；有冲突或格式不支持时整批不写入。不支持连贯会话或预设备份。','rw-p-note'));
    const rawInput=e('textarea');rawInput.rows=5;rawInput.setAttribute('aria-label','训练记录备份 JSON');
    const file=e('input');file.type='file';file.accept='.json,application/json';file.setAttribute('aria-label','训练记录备份文件');
    const restoreStatus=e('p',null,'rw-p-note');restoreStatus.setAttribute('role','status');
    let inspected=null,revision=0;
    const restore=btn('确认追加到浏览器',()=>{
      if(!inspected)return;
      try{
        if(inspected.text!==rawInput.value||localStorage.getItem(historyKey)!==inspected.raw)throw Error('预览后本地记录或输入已变化，请重新预览。');
        const next=[...sessions,...inspected.added].sort((a,b)=>timeValue(b)-timeValue(a));
        const raw=JSON.stringify(next);
        localStorage.setItem(historyKey,raw);
        sessions=next;savedHistoryRaw=raw;historyIssue='';sessionDate=sessionStreet=sessionScore='all';ratedOnly=false;sessionPage=0;
        const count=inspected.added.length;render();
        const notice=e('p','已追加 '+count+' 条训练记录。','rw-p-note');notice.setAttribute('role','status');notice.tabIndex=-1;body.append(notice);notice.focus();
      }catch(err){restoreStatus.textContent=err.message?.includes('重新预览')?err.message:'浏览器未能写入，现有记录未更改。';inspected=null;restore.disabled=true;}
    });
    restore.disabled=true;
    rawInput.oninput=()=>{revision++;inspected=null;restore.disabled=true;preview.disabled=false;restoreStatus.textContent='';};
    file.onchange=async()=>{
      const selected=file.files?.[0];if(!selected)return;
      rawInput.oninput();preview.disabled=true;
      const version=revision;
      const current=()=>version===revision&&restorePanel.isConnected;
      try{
        if(selected.size>trainingBackupLimit)throw Error(trainingBackupSizeError);
        const value=await selected.text();if(!current())return;
        rawInput.value=value;restoreStatus.textContent='文件已读取，请预览恢复。';
      }catch(err){if(current())restoreStatus.textContent=err.message||'无法读取备份文件。';}
      finally{if(current())preview.disabled=false;}
    };
    const preview=btn('预览恢复',()=>{
      inspected=null;restore.disabled=true;
      try{
        if(!openedHistory.readable||pendingHistory)throw Error('本页有无法读取或未保存的历史，不能合并；请先导出备份。');
        const raw=localStorage.getItem(historyKey);
        if((raw??null)!==savedHistoryRaw)throw Error('本地记录已在别处变动，请重新打开此页面后预览。');
        const {added,duplicates,conflicts,invalid}=prepareTrainingHistoryImport(rawInput.value,sessions);
        restoreStatus.textContent='可追加 '+added.length+' 条；已存在 '+duplicates+' 条；内容冲突 '+conflicts+' 条；格式不支持 '+invalid+' 条。未写入任何内容。';
        if(added.length){inspected={raw,text:rawInput.value,added};restore.disabled=false;}
      }catch(err){restoreStatus.textContent=err.message||'预览失败，未写入任何内容。';}
    });
    restorePanel.append(wrap('选择本地 JSON 文件',file),wrap('或粘贴 JSON',rawInput),preview,restore,restoreStatus);
    controls.append(
      select('日期','训练记录日期',[['all','全部日期'],['7','最近 7 天'],['30','最近 30 天']],sessionDate,v=>{sessionDate=v;}),
      select('街道','训练记录街道',[['all','所有街道'],...order.map(s=>[s,showStreet(s)])],sessionStreet,v=>{sessionStreet=v;}),
      select('评分来源','训练记录评分来源',[['all','全部评分来源'],['cfr','CFR 模型损失'],['approx','启发式差'],['unscored','未评分／未分类']],sessionScore,v=>{sessionScore=v;if(v==='unscored')ratedOnly=false;}),
      select('排序','训练记录排序',[['recent','最近练习'],['name','训练名称'],['decisions','决策数'],['cfr','CFR 总损失']],sessionSort,v=>{sessionSort=v;}),
      rated,download);
    const cutoff=sessionDate==='all'?-Infinity:Date.now()-Number(sessionDate)*86400000;
    const rows=sessions.filter(s=>{
      if((sessionStreet!=='all'&&s.street!==sessionStreet)||timeValue(s)<cutoff)return false;
      const kind=decisionKind(s);
      return (sessionScore==='all'||kind===sessionScore)&&(!ratedOnly||(kind!=='unscored'&&s.loss>handsDeviation));
    });
    const status=e('p',`筛选后 ${countSessionRuns(rows)} 轮 · ${rows.length} 个动作。`,'rw-p-note');status.setAttribute('role','status');body.append(controls,restorePanel,status);
    const matching=new Map();
    rows.forEach((r,i)=>{
      // A legacy row without a run cannot merge with another legacy row or a
      // present run, even if the latter's opaque ID resembles an array index.
      const key=r.run==null||r.run===''?r:r.run;
      let group=matching.get(key);
      if(!group){
        const name=r.drill?.name??(r.studyOrigin?.kind==='custom-turn-river-v1'?'转河联合训练':'决策训练');
        group={name,combo:r.combo,rows:[],recent:r,ordinal:i,cfr:0,cfrCount:0,approx:0,approxCount:0};matching.set(key,group);
      }
      group.rows.push(r);
      if(timeValue(r)>timeValue(group.recent))group.recent=r;
      const kind=decisionKind(r);
      if(kind==='cfr'){group.cfr+=r.loss;group.cfrCount++;}
      if(kind==='approx'){group.approx+=r.loss;group.approxCount++;}
    });
    const sorted=[...matching.values()].sort((a,b)=>{
      const rank=sessionSort==='name'?a.name.localeCompare(b.name,'zh-CN')
        :sessionSort==='decisions'?b.rows.length-a.rows.length
        :sessionSort==='cfr'?(b.cfrCount?b.cfr:-Infinity)-(a.cfrCount?a.cfr:-Infinity):0;
      return rank||timeValue(b.recent)-timeValue(a.recent)||a.ordinal-b.ordinal;
    });
    const list=e('section',null,'rw-p-session-list');list.setAttribute('aria-label','训练轮次');
    if(rows.length){
      const columns=e('div',null,'rw-p-session-columns');columns.setAttribute('aria-hidden','true');
      columns.append(...['日期','训练名称','决策数','CFR 总损失','CFR 平均损失'].map(label=>e('span',label)));
      list.append(columns);
    }
    if(!rows.length){
      const hasHistory=sessions.length>0, empty=e('div',null,'rw-p-session-empty');
      empty.append(e('h3',hasHistory?'当前筛选没有训练记录':'还没有保存的决策训练记录'),
        e('p',hasHistory?'清空条件后可查看同一批本地记录。':'回答一道本机练习题后，训练轮次和逐街决策会显示在这里。','rw-p-note'));
      if(hasHistory)empty.append(btn('清空训练记录筛选',()=>{
        sessionDate=sessionStreet=sessionScore='all';ratedOnly=false;sessionPage=0;render();
        findControl('训练记录日期')?.focus?.();
      },'rw-p-empty-next'));
      else empty.append(emptyTrainerLink());
      list.append(empty);
    }
    const pageSize=10,pageCount=Math.max(1,Math.ceil(sorted.length/pageSize));
    if(sessionReturning){
      const index=sorted.findIndex(g=>g.rows.includes(sessionReturn));
      if(index>=0)sessionPage=Math.floor(index/pageSize);
    }
    sessionPage=Math.max(0,Math.min(pageCount-1,sessionPage));
    const offset=sessionPage*pageSize;
    if(pageCount>1){
      const pager=e('nav',null,'rw-p-session-pagination');pager.setAttribute('aria-label','训练轮次分页');
      const make=(label,step)=>{
        const b=btn(label,()=>{
          const next=sessionPage+step;if(next<0||next>=pageCount)return;
          sessionPage=next;render();
          const other=step<0?'下一页':'上一页',same=findControl(label);
          (same&&!same.disabled?same:findControl(other))?.focus?.({preventScroll:true});
        });
        b.setAttribute('aria-label',label);b.disabled=sessionPage+step<0||sessionPage+step>=pageCount;return b;
      };
      const page=e('p',`第 ${offset+1}–${Math.min(offset+pageSize,sorted.length)} 轮，共 ${sorted.length} 轮`,'rw-p-note');
      page.setAttribute('role','status');pager.append(make('上一页',-1),page,make('下一页',1));body.append(pager);
    }
    let returnControl=null;
    for(const g of sorted.slice(offset,offset+pageSize)){
      const disclosure=e('details',null,'rw-p-session-round'),heading=e('summary');
      const ident=e('strong',g.name+' · '+(g.combo??'—'),'rw-p-session-ident');
      const total=e('span',ev(g.cfrCount?g.cfr:null)),mean=e('span',ev(g.cfrCount?g.cfr/g.cfrCount:null));
      total.setAttribute('data-total','CFR 总计');mean.setAttribute('data-total','CFR 平均');
      total.setAttribute('aria-label','CFR 总损失 '+total.textContent);mean.setAttribute('aria-label','CFR 平均损失 '+mean.textContent);
      heading.append(e('span',timeValue(g.recent)?new Date(g.recent.at).toLocaleString():'日期不详'),ident,e('span',g.rows.length+' 个决策'),total,mean);disclosure.append(heading);
      disclosure.ontoggle=()=>{
        if(!disclosure.open||disclosure.children.length>1)return;
        const detail=e('div',null,'rw-p-session-detail');
        detail.append(e('p','启发式平均差 '+ev(g.approxCount?g.approx/g.approxCount:null)+' · 当前轮纳入 '+g.rows.length+' 个匹配决策','rw-p-note'),dataTable(['训练时间','街道','手牌','牌面','节点','动作','参考频率','EV 差','模型','操作'],g.rows.map(r=>{
          const review=btn('回看此决策',()=>{sessionReview=sessionReturn=r;sessionReviewFocus=true;activeHand=null;activeDecision=0;navigate('hands');});
          if(r===sessionReturn)returnControl=review;
          return [timeValue(r)?new Date(r.at).toLocaleString():'日期不详',showStreet(r.street),r.combo,r.board||'—',r.node,r.action,pct(r.frequency),ev(r.loss),r.model,review];
        }),{narrowCards:true}));
        disclosure.append(detail);
      };
      if(sessionReturning&&g.rows.includes(sessionReturn)){
        disclosure.open=true;disclosure.ontoggle();
      }
      list.append(disclosure);
    }
    body.append(list);
    if(sessionReturning){
      sessionReturning=false;sessionReturn=null;
      const target=returnControl??title;
      target.focus?.({preventScroll:true});
      target.scrollIntoView?.({block:'nearest',inline:'nearest'});
    }
    if(rows.length){
      const summary=e('section',null,'rw-p-panel');
      summary.append(e('h3','逐街汇总'),
        e('p','基于全部筛选结果。同一轮可计入多个街道；启发式 EV 差不与 CFR 损失混算。','rw-p-note'),
        dataTable(['街道','轮数','决策数','CFR 评分数','CFR 平均损失','启发式评分数','启发式平均差','未评分／未分类'],sessionStreetBreakdown(rows)));
      body.append(summary);
    }
  }
  function renderStats(){
    const header=e('header',null,'rw-p-stats-head'), controls=e('div',null,'rw-p-row'), content=e('div');
    const status=e('p',null,'rw-p-note');status.id='practiceStatsStatus';status.setAttribute('role','status');
    const dates=e('div',null,'rw-p-stats-dates');
    const dateField=(label,value,change)=>{
      const input=e('input');input.type='date';input.value=value;
      input.setAttribute('aria-label',label);input.setAttribute('aria-describedby',status.id);
      input.onchange=()=>{change(input.value);populate();};return input;
    };
    const from=dateField('开始日期',statsFrom,v=>{statsFrom=v;}),to=dateField('结束日期',statsTo,v=>{statsTo=v;});
    dates.append(wrap('开始日期',from),wrap('结束日期',to));
    const period=option(statsPeriods,statsPeriod,v=>{statsPeriod=v;populate();},'统计日期');
    const street=option([['all','所有街道'],...order.map(x=>[x,showStreet(x)])],statsStreet,v=>{statsStreet=v;populate();},'统计街道');
    const reset=e('button','重置统计筛选');reset.type='button';
    reset.onclick=()=>{
      period.value=statsPeriod='all';street.value=statsStreet='all';
      from.value=statsFrom='';to.value=statsTo='';
      populate();period.focus();
    };
    controls.append(wrap('日期',period),wrap('街道',street),dates,reset);
    header.append(e('h2','Stats · 练习统计'),controls);
    body.append(header,status,content);
    const statsTable=(name,headers,rows)=>{
      const region=dataTable(headers,rows);
      region.className+=' rw-p-stats-data';region.tabIndex=0;
      region.setAttribute('role','region');region.setAttribute('aria-label',name);
      return region;
    };
    function populate(){
      dates.hidden=statsPeriod!=='custom';reset.hidden=statsPeriod==='all'&&statsStreet==='all';
      const {records,rounds,unscored,summary,days,groups,dateError}=practiceStatsCohort(sessions,{period:statsPeriod,street:statsStreet,from:statsFrom,to:statsTo});
      for(const field of [from,to])field.setAttribute('aria-invalid',String(dateError==='reversed'||(dateError==='invalid'&&!!field.value&&!validStatsDate(field.value))));
      if(dateError){
        status.textContent={empty:'请选择开始或结束日期，两端均包含。',invalid:'请输入有效日期。',reversed:'结束日期不能早于开始日期。'}[dateError];
        content.replaceChildren();
        return;
      }
      status.textContent=`匹配 ${rounds} 轮 · ${records.length} 个决策。各街道或日期可分别包含同一轮。`;
      if(!records.length){
        const hasHistory=sessions.length>0, empty=e('div',null,'rw-p-stats-empty');
        empty.append(e('h3',hasHistory?'当前筛选没有统计结果':'还没有本地决策训练记录'),
          e('p',hasHistory?'当前日期和街道没有匹配的决策。':'作答后可在这里查看各街道的本地训练表现。','rw-p-note'),
          hasHistory?btn('清空统计筛选',()=>reset.onclick(),'rw-p-empty-next'):emptyTrainerLink());
        content.replaceChildren(empty);
        return;
      }
      const reviewButtons=new Map(), byAction=new Map();
      for(const r of records){const key=statsActionKey(r),bucket=byAction.get(key)??[];bucket.push(r);byAction.set(key,bucket);}
      const reviewButton=(label,selected,source,scope=null)=>{
        const button=btn(label,()=>{
          statsReview={records:new Set(selected),source,scope};statsReviewFocus=true;activeHand=null;activeDecision=0;navigate('hands');
        });
        reviewButtons.set(source,button);return button;
      };
      const review=reviewButton('回看匹配决策',records,'all');
      const metric=(label,value,detail)=>{
        const box=e('article',null,'rw-p-stats-metric');
        box.append(e('p',label),e('strong',String(value)),e('p',detail));return box;
      };
      const mean=m=>ev(m.count?m.loss/m.count:null);
      const cards=e('section',null,'rw-p-stats-metrics');cards.setAttribute('aria-label','练习统计摘要');
      cards.append(metric('匹配轮数',rounds,'同一轮只计一次'),metric('匹配决策',records.length,'其中未评分或未分类 '+unscored+' 项'),
        metric('CFR 平均损失',mean(summary.cfr),'仅 '+summary.cfr.count+' 个已评分决策'),
        metric('启发式平均差',mean(summary.approx),'仅 '+summary.approx.count+' 个已评分决策'));
      const panels=e('div',null,'rw-p-stats-summary');
      const daily=e('section'), overview=e('section'), streets=e('section'), max=Math.max(1,...days.map(g=>g.decisions));
      daily.append(e('h3','每日练习'),e('p','使用浏览器的本地日期；只显示有记录的日期。','rw-p-note'),
        statsTable('每日练习数据',['日期','轮数','决策数'],days.map(g=>{
          const volume=e('span',String(g.decisions)),bar=e('progress',null,'rw-p-stats-bar');
          bar.max=max;bar.value=g.decisions;bar.setAttribute('aria-hidden','true');volume.append(bar);
          return [g.date||'日期不详',g.rounds,volume];
        })));
      streets.append(e('h3','按街道汇总'),e('p','CFR 与启发式分别计算。','rw-p-note'),
        statsTable('街道汇总数据',['街道','轮数','决策数','CFR 评分','CFR 平均损失','启发式评分','启发式平均差','未评分／未分类'],sessionStreetBreakdown(records)));
      overview.append(e('h3','练习总览'),cards,review,daily);panels.append(overview,streets);
      content.replaceChildren(e('p','宽表可在表格区域内横向滚动。','rw-p-note rw-p-stats-scroll-note'),panels,e('h3','按街道与动作明细'),
        statsTable('街道与动作明细数据',['街道','动作','次数','CFR 评分数','CFR 平均损失','启发式评分数','启发式平均差','回看'],groups.map(g=>{
          const key=statsActionKey(g), street=showStreet(g.street)||'街道不详',action=g.action||'动作不详',scope=street+' · '+action;
          const rowReview=reviewButton('回看',byAction.get(key)??[],key,scope);
          rowReview.className='rw-p-stats-drilldown';rowReview.setAttribute('aria-label','回看 '+scope);
          return [street,action,g.count,g.solverCount,ev(g.solverCount?g.solverLoss/g.solverCount:null),g.approxCount,ev(g.approxCount?g.approxLoss/g.approxCount:null),rowReview];
        })));
      if(statsReturning!==null){const target=reviewButtons.get(statsReturning)??review;statsReturning=null;target.focus?.();}
    }
    populate();
  }
  function renderPlay(){
    const page=e('div',null,'rw-p-play'),hero=e('section',null,'rw-p-play-hero');
    const art=e('div',null,'rw-p-play-art');art.setAttribute('aria-hidden','true');
    art.append(e('span'),boxCards(['As','Kd','7c']));
    hero.append(e('h1','Practice Poker'),e('p','从训练、范围构建或预设开始，再按手牌和轮次复盘本机结果。','rw-p-note'),art);
    const links=e('nav',null,'rw-p-play-cards');links.setAttribute('aria-label','练习入口');
    for(const [key,title,description,glyph] of practicePlayCards){
      const link=e('a',null,'rw-p-play-card');
      link.setAttribute('href',hrefFor(key));
      link.onclick=ev=>{
        if(ev&&(ev.button!==0||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey))return;
        ev?.preventDefault();navigate(key);
      };
      const icon=e('span',glyph,'rw-p-play-icon'),copy=e('span'),arrow=e('span','→');
      icon.setAttribute('aria-hidden','true');arrow.setAttribute('aria-hidden','true');
      copy.append(e('strong',title),e('small',description));link.append(icon,copy,arrow);links.append(link);
    }
    const results=e('section',null,'rw-p-play-results'),metrics=e('div',null,'rw-p-play-metrics');
    const records=sessions.filter(r=>r&&typeof r==='object'&&!Array.isArray(r));
    const tally={near:0,higher:0,approx:0,unscored:0};
    for(const r of records){
      const kind=decisionKind(r);
      const bucket=kind==='cfr'?(r.loss<=0.05?'near':'higher'):kind;
      tally[bucket]++;
    }
    for(const [label,value,isShare] of [
      ['已保存手牌',countSessionRuns(records),false],['已保存决策',records.length,false],
      ['CFR 损失 ≤ 0.05 BB',tally.near,true],['CFR 损失 > 0.05 BB',tally.higher,true],
      ['启发式决策',tally.approx,true],['未评分／未分类',tally.unscored,true],
    ]){
      const item=e('div',null,'rw-p-play-metric');
      item.append(e('span',label),e('strong',String(value)));
      if(isShare&&records.length){
        const bar=e('progress');bar.max=records.length;bar.value=value;bar.setAttribute('aria-label',label+'占全部已保存决策');item.append(bar);
      }
      metrics.append(item);
    }
    results.append(e('h2','Results · 本机练习分布'),metrics,e('p',records.length
      ?'按全部已保存决策计数。CFR 与启发式分开，不提供 EV Score。'
      :'还没有已保存的练习决策。先在 Trainer 回答一题，这里才会显示结果分布。','rw-p-note'));
    page.append(hero,links,results);body.append(page);
  }
  function renderHands(){
    const heading=e('header',null,'rw-p-hands-heading');
    heading.append(e('h2','Practiced hands · 练习手牌'));body.append(heading);
    if(sessionReview){
      const returns=e('div',null,'rw-p-row rw-p-session-review-return');
      returns.append(btn('返回训练记录',()=>navigate('sessions')),
        btn('恢复手牌筛选',()=>{sessionReview=sessionReturn=null;activeHand=null;activeDecision=0;render();}));
      body.append(e('p','从训练记录打开：回看指定决策及同一轮的其他街道，不改变原有手牌筛选。','rw-p-note'),returns);
    }
    if(trainerReview){
      const returns=e('div',null,'rw-p-row rw-p-session-review-return');
      returns.append(btn('返回当前训练',()=>navigate('drill')));
      body.append(e('p','从当前训练打开：回看本次决策及同一轮的其他街道，不改变原有手牌筛选。','rw-p-note'),returns);
    }
    if(statsReview){
      const returns=e('div',null,'rw-p-row rw-p-session-review-return');
      returns.append(btn('返回练习统计',()=>navigate('stats')),
        btn('恢复手牌筛选',()=>{statsReview=null;activeHand=null;activeDecision=0;render();body.querySelector('[aria-label="搜索练习手牌"]')?.focus?.();}));
      body.append(e('p',statsReview.scope?'从练习统计打开：'+statsReview.scope+'，仅匹配该分组中的决策。可继续回看同一轮其他决策，不改变原有手牌筛选。':'从练习统计打开：仅匹配该次统计的决策。可继续回看同一轮其他决策，不改变原有手牌筛选。','rw-p-note'),returns);
    }
    const search=e('input');search.type='search';search.maxLength=150;search.placeholder='例如 AsKd、翻牌、跟注';search.value=handsFilters.search;search.setAttribute('aria-label','搜索练习手牌');
    const list=e('section',null,'rw-p-hands-list'),detail=e('aside');
    list.setAttribute('aria-label','练习手牌列表');
    detail.setAttribute('aria-label','练习手牌回看');
    const work=e('div',null,'rw-p-hands-work');work.append(list,detail);
    const rowButtons=new Map();
    let visibleHands=[],manualReview=false,page=0,pageCount=1,sourceDetails=null;
    const pageSize=10,pager=e('nav',null,'rw-p-hands-pagination');
    pager.setAttribute('aria-label','练习手牌分页');
    function goPage(step){
      const next=page+step;
      if(next<0||next>=pageCount)return;
      page=next;activeHand=null;activeDecision=0;manualReview=false;
      populate();
      const [same,other]=step>0?[nextPage,previousPage]:[previousPage,nextPage];
      (same.disabled?other:same).focus?.({preventScroll:true});
    }
    const previousPage=btn('上一页',()=>goPage(-1)),nextPage=btn('下一页',()=>goPage(1));
    pager.append(previousPage,nextPage);
    function goTo(element){
      element?.focus?.({preventScroll:true});
      element?.scrollIntoView?.({block:'nearest',inline:'nearest'});
    }
    const row=e('div',null,'rw-p-row rw-p-hands-filters');
    row.setAttribute('role','group');row.setAttribute('aria-label','练习手牌筛选');
    function applyFilter(key,value){
      handsFilters[key]=value;store(handsKey,handsFilters);
      if(!manualReview){activeHand=null;activeDecision=0;page=0;}
      populate(key);
    }
    row.append(wrap('搜索',search),
      wrap('街道',option([['all','所有街道'],...order.map(v=>[v,showStreet(v)])],handsFilters.street,v=>applyFilter('street',v),'手牌街道')),
      wrap('结果',option(handsResultOptions,handsFilters.result,v=>applyFilter('result',v),'手牌结果')),
      wrap('排序',option(handsSortOptions,handsFilters.sort,v=>applyFilter('sort',v),'手牌排序')));
    if(!sessionReview&&!statsReview&&!trainerReview)body.append(row);
    body.append(work,e('p','只包含本机训练。结果筛选可同时找出两种模型的偏差记录，但 CFR 损失与启发式差分别显示和排序，未评分或未分类记录不会算作低偏差。','rw-p-note'));
    function populate(changedFilter){
      const exactReview=sessionReview??trainerReview;
      const groups=exactReview
        ?rankedHands(sessions,handsDefaults).flatMap(g=>{
          const focus=g.decisions.indexOf(exactReview);
          return focus<0?[]:[{...g,focus}];
        })
        :statsReview?rankedHands(sessions,handsDefaults,statsReview.records):rankedHands(sessions,handsFilters);
      pageCount=Math.max(1,Math.ceil(groups.length/pageSize));
      const selectedIndex=groups.findIndex(g=>g.key===activeHand);
      if(selectedIndex>=0)page=Math.floor(selectedIndex/pageSize);
      else if(changedFilter)page=0;
      page=Math.min(page,pageCount-1);
      const offset=page*pageSize,shown=groups.slice(offset,offset+pageSize);
      const retained=selectedIndex<0?null:groups[selectedIndex];
      if(!retained){activeHand=shown[0]?.key??null;activeDecision=shown[0]?.focus??0;manualReview=false;}
      else if(changedFilter&&changedFilter!=='sort'&&!retained.matchedDecisions.includes(activeDecision))activeDecision=retained.focus;
      visibleHands=shown;
      rowButtons.clear();
      const range=shown.length?' · 第 '+(offset+1)+'–'+(offset+shown.length)+' 手':'';
      const count=e('p','筛选后 '+groups.length+' 手牌'+range,'rw-p-note');
      count.setAttribute('role','status');
      list.replaceChildren(count);
      if(pageCount>1){
        previousPage.disabled=page===0;nextPage.disabled=page===pageCount-1;
        list.append(pager);
      }
      detail.hidden=!shown.length;
      if(!shown.length){
        detail.replaceChildren();
        const empty=e('div',null,'rw-p-hands-empty');
        empty.append(e('h3',sessions.length?'暂无符合条件的记录':'还没有已保存的练习手牌'));
        if(sessions.length&&!exactReview){
          empty.append(e('p','可以调整或清空手牌筛选。','rw-p-note'),btn('清空手牌筛选',()=>{
            handsFilters={...handsDefaults};store(handsKey,handsFilters);activeHand=null;activeDecision=0;render();
            body.querySelector('[aria-label="搜索练习手牌"]')?.focus?.();
          }));
        }else if(!exactReview){
          empty.append(e('p','回答一道本机练习题后，才会出现可回看的记录。','rw-p-note'),emptyTrainerLink());
        }
        list.append(empty);
        return;
      }
      const table=dataTable(['最近练习','手牌','匹配／总决策','覆盖街道','最大 CFR 损失','最大启发式差','操作'],shown.map(g=>{
        const button=btn('回看',()=>{
          activeHand=g.key;activeDecision=g.focus;manualReview=true;
          for(const [key,b] of rowButtons) b.setAttribute('aria-pressed',String(key===activeHand));
          goTo(renderReplay());
        });
        button.setAttribute('aria-label','回看 '+g.combo);
        button.setAttribute('aria-pressed',String(g.key===activeHand));
        rowButtons.set(g.key,button);
        return [g.recent.at?new Date(g.recent.at).toLocaleString():'—',g.combo,g.matches+'／'+g.decisions.length,[...new Set(g.decisions.map(d=>showStreet(d.street)))].join(' → '),ev(g.cfr),ev(g.approx),button];
      }),{narrowCards:true});
      table.tabIndex=0;table.setAttribute('role','region');table.setAttribute('aria-label','练习手牌表格');
      list.append(table);
      renderReplay();
    }
    function renderReplay(focusDecision=false){
      detail.replaceChildren();
      const selected=visibleHands.find(g=>g.key===activeHand);
      if(!selected)return null;
      const r=selected.decisions[activeDecision]??selected.decisions[0];
      const overview=e('div',null,'rw-p-panel');
      const title=e('h3','回看 · '+selected.combo,'rw-p-hands-details-title');title.tabIndex=-1;
      overview.append(title,btn('返回手牌列表',()=>goTo(rowButtons.get(selected.key))),e('p','每个按钮对应当时作答时看到的独立牌面和参考策略。','rw-p-note'));
      const timeline=e('div',null,'rw-p-row');
      timeline.setAttribute('role','group');timeline.setAttribute('aria-label','本轮决策');
      let pressed;
      selected.decisions.forEach((d,i)=>{
        const b=btn(showStreet(d.street)+' · '+d.action,()=>{activeDecision=i;manualReview=true;renderReplay(true);},i===activeDecision?'active':'');
        if(i===activeDecision)pressed=b;
        b.setAttribute('aria-pressed',String(i===activeDecision));timeline.append(b);
      });
      if(r.drill)overview.append(e('p','当时的预设：'+r.drill.name+' · '+showStreet(r.drill.street)+' · '+(r.drill.feedback==='manual'?'手动揭示':'立即反馈'),'rw-p-note'));
      overview.append(timeline);
      const felt=e('div',null,'rw-p-table');
      const multiSize=r.tree===true&&r.model==='河牌 CFR';
      felt.append(e('span',r.node,'rw-p-player'),boxCards(cards(r.board??'').map(i=>deck[i])),boxCards(cards(r.combo).map(i=>deck[i])),e('span',practiceDecisionModel(r)+' · '+(r.pot!=null?(multiSize?'树根底池 ':'底池 ')+r.pot+' BB':'未记录底池')+(r.bet!=null?' · 下注 '+r.bet+' BB':r.betSizes?.length?' · 下注档位 '+r.betSizes.join('/')+' BB':''),'rw-p-fact'));
      const kind=decisionKind(r);
      overview.append(felt,e('p','已选 '+r.action+' · 参考频率 '+pct(r.frequency)+' · '+(kind==='cfr'?'模型 EV 损失 '+ev(r.loss):kind==='approx'?'启发式 EV 差 '+ev(r.loss):Number.isFinite(r.loss)&&r.loss>=0?'未分类的历史 EV 差 '+ev(r.loss):'没有 EV 评分'),'rw-p-summary'));
      if(r.actions?.length)overview.append(dataTable(['动作','参考频率','EV'],r.actions.map(x=>[x.label,pct(x.frequency),ev(x.value)])));
      else overview.append(e('p','这条记录未保存其他动作的 EV。','rw-p-note'));
      const origin=readRiverStudyOrigin(r.studyOrigin);
      sourceDetails=practiceDecisionSource(r,origin,sourceDetails?.open??false);overview.append(sourceDetails);
      if(origin&&onRestoreStudy){
        const feedbackNode=e('p',null,'rw-p-warning');feedbackNode.setAttribute('role','status');
        const restore=btn('回到原 Study 节点',async()=>{
          restore.disabled=true;feedbackNode.textContent='正在核对原模型与节点…';
          try{await onRestoreStudy(origin,()=>restore.isConnected!==false);}
          catch(err){feedbackNode.textContent=err.message||'无法恢复原局面。';}
          finally{restore.disabled=false;}
        });
        overview.append(restore,feedbackNode);
      }else overview.append(e('p','此记录未保存可恢复的原 Study 节点。','rw-p-note'));
      detail.append(overview);
      if(focusDecision)goTo(pressed);
      return title;
    }
    search.oninput=()=>applyFilter('search',search.value.slice(0,150));
    populate();
    if(sessionReviewFocus||statsReviewFocus||trainerReviewFocus){sessionReviewFocus=false;statsReviewFocus=false;trainerReviewFocus=false;goTo(detail.querySelector('h3'));}
  }
  function renderMultiRange(context){
    switchRangeDraft(context.key);
    const {origin,rows,labels,board,actor,currentPot}=context;
    if(!rows.some(row=>row.combo===rangeFocus))rangeFocus=rows[0].combo;
    const current=rows.find(row=>row.combo===rangeFocus);
    const heading=e('h2','范围构建器 · 多动作');heading.tabIndex=-1;
    heading.setAttribute('data-range-focus','multi-title');
    const spot=e('section',null,'rw-p-range-spot');
    spot.append(e('h3','已求解的河牌决策'),e('p','本地河牌 CFR · '+origin.nodeId+' · '+(actor===0?'OOP':'IP')+
      ' · 当前底池 '+currentPot+' BB · 有效筹码设置 '+origin.config.stack+' BB','rw-p-note'),
      boxCards(board.map(i=>deck[i])),e('p','仅当前已应用的未锁定决策；切换节点后草稿按原局面隔离，刷新不保留。','rw-p-note'));
    if(onOpenStudy)spot.append(btn('返回多尺寸研究',onOpenStudy));
    const editor=e('section',null,'rw-p-range-edit'), result=e('section',null,'rw-p-range-result');
    const label=combo=>combo.replace(/[shdc]/g,s=>({s:'♠',h:'♥',d:'♦',c:'♣'}[s]));
    const pick=option(rows.map(r=>[r.combo,r.hand+' · '+label(r.combo)+(edited[r.combo]?' · 已填写':'')]),rangeFocus,value=>{
      rangeFocus=value;render();focus('multi-pick');
    },'选择具体组合');
    pick.setAttribute('data-range-focus','multi-pick');
    const controls=e('div',null,'rw-p-range-tools');
    const changes=e('div',null,'rw-p-range-tools');
    const status=e('p',null,'rw-p-note');status.setAttribute('aria-live','polite');
    const batch=e('section',null,'rw-p-range-utility');
    const batchInfo=e('p',null,'rw-p-note');batchInfo.setAttribute('role','status');
    batchInfo.id='rw-p-multi-batch-preview';
    const batchScope=option([['pair','口袋对子'],['suited','同花非对子'],['offsuit','非同花非对子'],['all','全部可达组合']],
      rangeBulkCategory,value=>{rangeBulkCategory=value;sync();},'批量范围类别');
    batchScope.setAttribute('data-range-focus','multi-batch-scope');
    function batchRows(){
      return rows.filter(r=>rangeBulkCategory==='all'||(rangeBulkCategory==='pair'?r.hand.length===2:
        r.hand.endsWith(rangeBulkCategory==='suited'?'s':'o')));
    }
    const inputs=labels.slice(0,-1).map((name,i)=>{
      const input=e('input');input.type='number';input.min='0';input.max='100';input.step='1';
      input.value=String(edited[current.combo]?.[i]??0);
      input.setAttribute('aria-label',name+' 频率（%）');input.oninput=()=>sync();
      controls.append(wrap(name+' (%)',input));return input;
    });
    function focus(id){body.querySelector('[data-range-focus="'+id+'"]')?.focus?.();}
    function command(name,id,fn,disabled=false){
      const x=btn(name,fn);x.disabled=disabled;x.setAttribute('data-range-focus',id);changes.append(x);return x;
    }
    function refresh(id){render();focus(id);}
    function commit(next){
      rangeUndo.push(edited);if(rangeUndo.length>100)rangeUndo.shift();
      edited=next;rangeRedo=[];
    }
    function pending(){
      const values=inputs.map(inp=>inp.value.trim()===''?NaN:Number(inp.value));
      const sum=values.reduce((a,b)=>a+b,0);
      return sum<=100&&values.every(v=>Number.isInteger(v)&&v>=0)?[...values,100-sum]:null;
    }
    function sync(){
      const mix=pending();
      apply.disabled=!mix||mix.every((v,i)=>v===edited[current.combo]?.[i]);
      const selected=batchRows(), targets=selected.filter(r=>!Object.hasOwn(edited,r.combo));
      batchApply.disabled=!mix||!targets.length;
      const count='类别内 '+selected.length+' 个可达组合 · 保留已填写 '+(selected.length-targets.length)+' 个 · 将填入 '+targets.length+' 个。';
      if(batchInfo.textContent!==count)batchInfo.textContent=count;
      status.textContent=mix?labels.at(-1)+'使用剩余 '+mix.at(-1)+'%，合计 100%。':'请输入非负整数百分比，已填动作合计不能超过 100%。';
    }
    const apply=command('应用到当前组合','multi-apply',()=>{
      const mix=pending();
      if(!mix||apply.disabled)return;
      commit({...edited,[current.combo]:mix});refresh('multi-pick');
    });
    command('清除当前组合','multi-clear',()=>{
      if(!Object.hasOwn(edited,current.combo))return;
      const next={...edited};delete next[current.combo];commit(next);refresh('multi-pick');
    },!Object.hasOwn(edited,current.combo));
    command('撤销','multi-undo',()=>{if(rangeUndo.length){rangeRedo.push(edited);edited=rangeUndo.pop();refresh('multi-pick');}},!rangeUndo.length);
    command('重做','multi-redo',()=>{if(rangeRedo.length){rangeUndo.push(edited);edited=rangeRedo.pop();refresh('multi-pick');}},!rangeRedo.length);
    const batchApply=btn('批量填入未编辑组合',()=>{
      const mix=pending(),targets=batchRows().filter(r=>!Object.hasOwn(edited,r.combo));
      if(!mix||!targets.length)return;
      const next={...edited};
      for(const r of targets)next[r.combo]=mix.slice();
      commit(next);refresh('multi-batch-scope');
    });
    batchApply.setAttribute('data-range-focus','multi-batch-apply');
    batchApply.setAttribute('aria-describedby',batchInfo.id);
    batch.append(e('h4','按类别批量填入'),e('p','使用上方当前输入的动作频率，只填未编辑组合，不覆盖已填写组合。整批可一次撤销。','rw-p-note'),
      wrap('批量类别',batchScope),batchInfo,batchApply);
    sync();
    editor.append(e('h3','填写组合动作频率'),wrap('具体组合',pick),boxCards(current.combo.match(/../g)),
      controls,status,changes,e('p','单组合修改须显式应用。未填写的组合不计入评分。','rw-p-note'),batch);

    const cmp=multiRangeComparison(context,edited);
    const changed=rangeSubmitted&&edited!==rangeSubmitted.edits;
    const summary=cmp.filled+'/'+rows.length+' 个组合 · 到达覆盖 '+pct(cmp.coverage);
    result.append(e('h3','当前练习进度'),e('p',summary,'rw-p-fact'));
    const exportStatus=e('p',null,'rw-p-note');exportStatus.setAttribute('role','status');
    const exportDraft=btn('下载练习草稿 CSV',()=>{
      const csv=multiRangeDraftCsv(context,edited);
      if(!csv)return;
      let url;
      try{
        url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
        const a=e('a');a.href=url;a.download='river-workbench-range-draft.csv';a.click();
        exportStatus.textContent='已生成 '+cmp.filled+' 个组合、'+(cmp.filled*labels.length)+' 条动作频率。';
      }catch{exportStatus.textContent='无法生成下载，请重试；草稿仍保留。';}
      finally{if(url)setTimeout(()=>URL.revokeObjectURL(url),500);}
    });
    exportDraft.disabled=!cmp.filled;exportDraft.setAttribute('data-range-focus','multi-export');
    result.append(exportDraft,e('p','仅导出当前草稿已应用的组合与各动作频率（含 0%）。不含参考答案、到达权重或牌面。草稿不等于上次提交。','rw-p-note'),exportStatus);
    const submit=btn(rangeSubmitted?'重新提交并对照':'提交并对照',()=>{
      if(!cmp.filled||(rangeSubmitted&&!changed))return;
      rangeSubmitted={comparison:cmp,edits:edited};refresh('multi-assessed');
    });
    submit.disabled=!cmp.filled||!!(rangeSubmitted&&!changed);submit.setAttribute('data-range-focus','multi-submit');result.append(submit);
    if(!rangeSubmitted)result.append(e('p','提交后才显示参考频率和差距。','rw-p-note'));
    else{
      const old=rangeSubmitted,score=old.comparison;
      const title=e('h4','上次提交的范围对照');title.tabIndex=-1;title.setAttribute('data-range-focus','multi-assessed');
      const hide=btn('隐藏对照，继续练习',()=>{rangeSubmitted=null;refresh(cmp.filled?'multi-submit':'multi-pick');});
      result.append(title,e('p',score.filled+'/'+rows.length+' 个组合 · 到达覆盖 '+pct(score.coverage)+
        ' · 加权总变差 '+(100*score.distance).toFixed(2)+' 个百分点','rw-p-fact'),hide);
      if(changed)result.append(e('p','草稿已修改，重新提交才更新评分。','rw-p-warning'));
      result.append(dataTable(['动作','提交加权均值','参考加权均值'],labels.map((name,i)=>[name,pct(score.user[i]),pct(score.reference[i])]),{narrowCards:true,firstLabel:false}));
      const previous=old.edits[current.combo];
      if(previous)result.append(e('h4',label(current.combo)+' · 上次提交'),dataTable(['动作','提交频率','本机参考'],
        labels.map((name,i)=>[name,pct(previous[i]/100),pct(current.p[i])]),{narrowCards:true,firstLabel:false}));
      result.append(e('p','每个组合先取全部动作绝对差之和的一半，再按该组合到达节点的权重平均。不是 EV 损失。','rw-p-note'));
    }
    const work=e('div',null,'rw-p-range-work');work.append(editor,result);body.append(heading,spot,work);
  }
  function renderRange(){
    if(rangeTree){renderMultiRange(rangeTree);return;}
    const {st,studyResult,sid}=currentOptions(), node=pickNode(studyResult,sid??'oop');
    body.append(e('h2','范围构建器'));
    const spot=e('section',null,'rw-p-range-spot');spot.append(e('h3','起始局面'));body.append(spot);
    function draftNote(){
      return e('p',(rangeRestored?'已恢复此节点的练习草稿。':'')+
        '草稿按已求解节点分开，仅保留在当前标签页。最多记住最近 '+rangeDraftLimit+' 个离开的草稿；刷新不保留。'+
        (rangeDraftEvicted?'已超出该上限，最早离开的草稿已移除。':''),'rw-p-note');
    }
    const unavailable=st.mode&&st.mode!=='cash'&&st.mode!=='custom'?'当前 Study 方案不支持范围练习。此处不会用之前的经典策略代替。':
      st.terminal?'当前 Study 行动线已结束，没有可练习的决策。':
      !node||node.actions?.length!==2?'先在策略研究载入只有两个合法动作的决策节点，再估计混合频率。':'';
    if(unavailable){
      switchRangeDraft(null);
      const reason=e('p',unavailable,'rw-p-note');reason.setAttribute('role','status');
      spot.append(reason,draftNote());
      if(onOpenStudy)spot.append(btn('返回策略研究',onOpenStudy));
      return;
    }
    const shownCfg=studyResult.cfg??{};
    let reference=rangeReferenceKeys.get(node);
    if(reference===undefined){
      reference=JSON.stringify(node.hands.map(({hand,combo,reach,p})=>[hand,combo,reach,p]));
      rangeReferenceKeys.set(node,reference);
    }
    switchRangeDraft(JSON.stringify([st.street,backupCanonical(shownCfg),node.id,node.actions,studyResult.version,reference]));
    const boardIds=cards(shownCfg.board??'').slice(0,nCards[st.street]??0);
    const publicBoard=boardIds.map(i=>deck[i]);
    const cmp=rangeComparison(node.hands,edited,boardIds),cells=new Map();
    spot.append(e('p',showStreet(st.street)+' / '+node.title+' / '+modelLabel(st.street),'rw-p-note'),
      e('p',(publicBoard.length?'牌面 '+publicBoard.join(' ')+' · ':'')+'动作：'+node.actions.join(' / '),'rw-p-note'),draftNote());
    const work=e('div',null,'rw-p-range-work'),editor=e('section',null,'rw-p-range-edit'),result=e('section',null,'rw-p-range-result');
    editor.setAttribute('aria-label','混合频率编辑');work.append(editor,result);body.append(work);

    const tools=e('div',null,'rw-p-range-tools');
    tools.setAttribute('role','group');tools.setAttribute('aria-label','范围编辑工具');
    const input=e('input');input.type='number';input.min='0';input.max='100';input.step='1';input.value=String(paint);
    const readPaint=()=>{paint=Math.max(0,Math.min(100,getNum(input.value.trim()===''?NaN:input.value,paint)));};
    input.onchange=()=>{readPaint();input.value=String(paint);};
    function restoreFocus(name){
      const target=body.querySelector('[data-range-focus="'+name+'"]');
      if(target&&!target.disabled)target.focus?.();
      else body.querySelector('.rw-p-range-tools input')?.focus?.();
    }
    function commit(next){
      rangeUndo.push(edited);if(rangeUndo.length>100)rangeUndo.shift();
      edited=next;rangeRedo=[];
    }
    function command(id,label,enabled,callback,after=id){
      const control=btn(label,()=>{if(!enabled)return;callback();render();restoreFocus(after);});
      control.setAttribute('data-range-focus',id);control.disabled=!enabled;return control;
    }
    tools.append(wrap(node.actions[1]+'频率 (%)',input),
      command('undo','Undo · 撤销',rangeUndo.length>0,()=>{rangeRedo.push(edited);edited=rangeUndo.pop();}),
      command('redo','Redo · 重做',rangeRedo.length>0,()=>{rangeUndo.push(edited);edited=rangeRedo.pop();}),
      command('reset','Reset · 重置',cmp.n>0,()=>commit(Object.create(null))));
    editor.append(tools,e('p','另一动作使用剩余频率，两项合计 100%。','rw-p-note'));
    const rangeGrid=e('div',null,'rw-p-grid');
    rangeGrid.setAttribute('role','group');rangeGrid.setAttribute('aria-label','手牌频率矩阵');
    if(!cmp.classes.has(rangeFocus))rangeFocus=grid.find(hand=>cmp.classes.has(hand))??null;
    const comboPanel=e('section',null,'rw-p-range-combos');
    comboPanel.id='rw-p-range-combos';
    comboPanel.setAttribute('aria-label','具体花色组合');
    const pin=btn('固定当前牌型',()=>{
      if(!hasConcrete(rangeFocus))return;
      rangePin=rangePin===rangeFocus?null:rangeFocus;rangeSuit='all';
      render();restoreFocus('pin');
    });
    pin.setAttribute('aria-controls',comboPanel.id);pin.setAttribute('data-range-focus','pin');tools.append(pin);
    function hasConcrete(hand){return [...(cmp.classes.get(hand)?.combos.keys()??[])].some(Boolean);}
    function syncPin(){
      const isPinned=!!rangeFocus&&rangePin===rangeFocus;
      pin.disabled=!hasConcrete(rangeFocus);
      pin.textContent=isPinned?'取消固定 '+rangeFocus:'固定当前牌型'+(rangeFocus?' '+rangeFocus:'');
      pin.setAttribute('aria-expanded',String(!!rangePin));
    }
    syncPin();
    const steps={ArrowLeft:-1,ArrowRight:1,ArrowUp:-13,ArrowDown:13};
    grid.forEach((hand,index)=>{
      const g=cmp.classes.get(hand);
      const b=btn(hand,()=>{
        if(!g)return;readPaint();rangeFocus=hand;
        if(edited[hand]!==paint/100)commit({...edited,[hand]:paint/100});
        render();restoreFocus(hand);
      },g?.user!=null?'rw-edited':'');
      b.disabled=!g;b.tabIndex=hand===rangeFocus?0:-1;
      b.setAttribute('data-range-focus',hand);
      if(hand===rangePin)b.setAttribute('data-range-pinned','true');
      b.onfocus=()=>{const previous=cells.get(rangeFocus);if(previous&&previous!==b)previous.tabIndex=-1;const changed=rangeFocus!==hand;rangeFocus=hand;b.tabIndex=0;if(changed){syncUtility();syncPin();}};
      b.onkeydown=event=>{
        const step=steps[event.key];if(!step||!g)return;
        event.preventDefault();
        for(let j=index+step;j>=0&&j<grid.length;j+=step){
          if(Math.abs(step)===1&&Math.floor(j/13)!==Math.floor(index/13))break;
          if(!cmp.classes.has(grid[j]))continue;
          cells.get(grid[j])?.focus();break;
        }
      };
      if(g?.user!=null)b.style.background=`linear-gradient(90deg,#893f35 ${100*g.user}%,#355745 ${100*g.user}%)`;
      b.setAttribute('aria-label',hand+(g?.user!=null?' · '+node.actions[1]+' '+pct(g.user)+' / '+node.actions[0]+' '+pct(1-g.user):''));
      cells.set(hand,b);rangeGrid.append(b);
    });
    editor.append(rangeGrid,comboPanel);
    comboPanel.hidden=!rangePin;
    if(rangePin){
      const suits=[['all','全部'],['s','♠ 黑桃'],['h','♥ 红桃'],['d','♦ 方片'],['c','♣ 梅花']];
      const suit=option(suits,rangeSuit,value=>{rangeSuit=value;render();restoreFocus('combo-suit');},'筛选组合包含花色');
      suit.setAttribute('data-range-focus','combo-suit');
      const list=e('ul',null,'rw-p-range-combo-list');
      const pinned=cmp.classes.get(rangePin),allCombos=[...pinned.combos.values()].filter(c=>c.combo);
      const visible=allCombos.filter(c=>rangeSuit==='all'||c.combo[1]===rangeSuit||c.combo[3]===rangeSuit);
      comboPanel.append(e('h4','已固定 '+rangePin),wrap('包含花色',suit),
        e('p','显示组合 '+visible.length+'/'+allCombos.length+'。点击组合应用当前画笔；单独设置优先于整类画笔。','rw-p-note'));
      if(!visible.length)comboPanel.append(e('p','该花色没有可达组合。','rw-p-note'));
      for(const c of visible){
        const label=c.combo.replace(/[shdc]/g,x=>({s:'♠',h:'♥',d:'♦',c:'♣'}[x]));
        const key='combo:'+c.combo,removeKey='remove:'+c.combo;
        const apply=btn(label+(c.user!=null?' · '+pct(c.user)+(c.override?' 单独设置':' 继承整类'):''),()=>{
          readPaint();if(edited[key]!==paint/100)commit({...edited,[key]:paint/100});
          render();restoreFocus(key);
        });
        apply.setAttribute('data-range-focus',key);
        apply.setAttribute('aria-label','设置组合 '+label+(c.user!=null?' · '+pct(c.user):''));
        const row=e('li');row.append(apply);
        if(c.override){
          const clear=btn('清除',()=>{
            const next={...edited};delete next[key];commit(next);render();restoreFocus(key);
          });
          clear.setAttribute('aria-label','清除组合 '+label+' 的单独设置');clear.setAttribute('data-range-focus',removeKey);row.append(clear);
        }
        list.append(row);
      }
      comboPanel.append(list);
    }
    const utilities=e('div',null,'rw-p-range-utilities'),utilityPanel=e('section',null,'rw-p-range-utility');
    utilities.setAttribute('role','group');utilities.setAttribute('aria-label','范围参考工具');
    utilityPanel.id='rw-p-range-utility';
    for(const [id,label] of [['tools','Tools · 工具'],['hint','Hint · 提示'],['table','Table · 牌桌']]){
      const trigger=btn(label,()=>{rangeUtility=rangeUtility===id?null:id;render();restoreFocus(id);});
      trigger.setAttribute('aria-expanded',String(rangeUtility===id));trigger.setAttribute('aria-controls',utilityPanel.id);
      trigger.setAttribute('data-range-focus',id);utilities.append(trigger);
    }
    result.append(utilities,utilityPanel);
    function syncUtility(){
      utilityPanel.hidden=!rangeUtility;utilityPanel.replaceChildren();
      if(!rangeUtility)return;
      const focus=rangeFocus,g=cmp.classes.get(focus);
      if(rangeUtility==='tools'){
        utilityPanel.setAttribute('aria-label','范围工具');
        const keys=[focus,...[...(g?.combos.keys()??[])].filter(Boolean).map(c=>'combo:'+c)];
        const canClear=keys.some(k=>k&&Object.hasOwn(edited,k));
        const clear=btn('清除当前牌型',()=>{
          if(!canClear)return;
          const next={...edited};for(const k of keys)delete next[k];
          commit(next);render();restoreFocus('tools');
        });
        clear.disabled=!canClear;
        utilityPanel.append(e('h4','范围工具'),e('p',focus?'当前牌型：'+focus:'没有可达牌型。','rw-p-note'),clear);
        const bulk=e('div',null,'rw-p-range-bulk'),summary=e('p',null,'rw-p-note');
        summary.id='rw-p-range-bulk-scope';summary.setAttribute('role','status');
        const category=option([['pair','口袋对子'],['suited','同花非对子'],['offsuit','非同花非对子']],rangeBulkCategory,value=>{
          rangeBulkCategory=value;syncBulk();
        },'批量范围类别');
        category.setAttribute('data-range-focus','bulk-category');
        const apply=btn('批量应用画笔',()=>{
          readPaint();
          const keys=categoryKeys(), changed=keys.filter(key=>edited[key]!==paint/100);
          if(!changed.length)return;
          const next={...edited};for(const key of changed)next[key]=paint/100;
          commit(next);render();restoreFocus('bulk-apply');
        });
        apply.setAttribute('data-range-focus','bulk-apply');
        apply.setAttribute('aria-describedby',summary.id);
        const categoryKeys=()=>grid.filter(hand=>cmp.classes.has(hand)&&(
          rangeBulkCategory==='pair'?hand.length===2:hand.endsWith(rangeBulkCategory==='suited'?'s':'o')
        ));
        function syncBulk(){
          const keys=categoryKeys();
          summary.textContent=keys.length
            ?'范围：当前节点 '+keys.length+' 个可达牌型，更新整类频率，保留已单独设置的组合。可一次撤销。'
            :'当前节点没有此类别的可达牌型。';
          apply.disabled=!keys.length;
        }
        syncBulk();
        bulk.append(e('h4','按类别批量编辑'),wrap('批量范围类别',category),summary,apply);
        utilityPanel.append(bulk);
        const recipe=e('section',null,'rw-p-range-bulk');
        const toggle=btn(rangeExport?'隐藏范围文本':'显示范围文本',()=>{
          rangeExport=!rangeExport;render();restoreFocus('range-export-toggle');
        });
        toggle.setAttribute('data-range-focus','range-export-toggle');
        toggle.setAttribute('aria-expanded',String(rangeExport));
        toggle.setAttribute('aria-controls','rw-range-export');
        const content=e('div',null,'rw-p-range-bulk');content.id='rw-range-export';content.hidden=!rangeExport;
        if(rangeExport){
          const output=e('textarea');output.readOnly=true;output.rows=4;output.spellcheck=false;
          output.setAttribute('aria-label','加权组合范围文本');
          const measure=e('p',null,'rw-p-note');measure.setAttribute('role','status');
          const action=option(node.actions.map((label,i)=>[String(i),label]),String(rangeExportAction),value=>{
            rangeExportAction=Number(value);syncExport();
          },'导出动作');
          function syncExport(){
            output.value=editedRangeText(cmp,rangeExportAction);
            output.hidden=!output.value;
            measure.textContent=output.value
              ?'已填写的具体组合：'+cmp.filledCombos+' 个。每项格式为「组合:频率」，可手动复制。'
              :'当前没有已填写的具体组合可导出。';
          }
          syncExport();
          content.append(wrap('导出动作',action),measure,output,
            e('p','仅列出当前节点中可达且已填写的具体组合。不含未填写或被阻断的组合，也不补齐仅有牌型的旧数据。0 是已知的动作频率，不代表未知。此处的权重是所选动作频率，未乘到达权重。','rw-p-note'));
        }
        recipe.append(e('h4','导出已编辑范围'),toggle,content);utilityPanel.append(recipe);

      }else if(rangeUtility==='hint'){
        utilityPanel.setAttribute('aria-label','本机策略提示');
        utilityPanel.append(e('h4','本机策略提示'),g
          ?e('p',focus+' · '+node.actions[0]+' '+pct(1-g.freq)+' / '+node.actions[1]+' '+pct(g.freq),'rw-p-summary')
          :e('p','当前节点没有可用的牌型参考频率。','rw-p-note'),
          e('p','同牌型按组合到达权重汇总；切换矩阵焦点可查看其他牌型。'+(st.street==='river'?'':'当前街道为启发式参考。'),'rw-p-note'));
      }else{
        utilityPanel.setAttribute('aria-label','当前节点牌桌');
        const facts=e('dl',null,'rw-p-range-table');
        const bb=value=>Number.isFinite(value)&&value>=0?value+' BB':'未记录';
        const actor=node.id?.startsWith('oop')?'OOP · 位置外':node.id?.startsWith('ip')?'IP · 位置内':'未记录';
        for(const [label,value] of [['街道',showStreet(st.street)],['行动位置',actor],['决策节点',node.title??'未记录'],['起始底池',bb(shownCfg.pot)],['有效筹码设置',bb(shownCfg.stack)]]){
          const pair=e('div');pair.append(e('dt',label),e('dd',value));facts.append(pair);
        }
        utilityPanel.append(e('h4','当前节点牌桌'),publicBoard.length?boxCards(publicBoard):e('p',st.street==='preflop'?'翻前未发公共牌。':'未记录公共牌。','rw-p-note'),facts);
      }
    }
    syncUtility();
    const resultHeader=e('div',null,'rw-p-range-result-head');
    resultHeader.append(e('h3','当前练习进度'));
    const coverageSummary=c=>`${c.n}/${c.classes.size} 类${c.nCombos?' · '+c.filledCombos+'/'+c.nCombos+' 组合':''} · 覆盖 ${pct(c.coverage)}`;
    const coverage=e('p',coverageSummary(cmp),'rw-p-fact');
    coverage.setAttribute('role','status');
    resultHeader.append(coverage);
    const submitTools=e('div',null,'rw-p-range-results-tabs');
    const draftChanged=rangeSubmitted!==null&&edited!==rangeSubmitted.edits;
    submitTools.append(command('submit-result',rangeSubmitted?'重新提交并对照':'提交并对照',cmp.n>0&&(!rangeSubmitted||draftChanged),()=>{
      // Edits use copy-on-write. Capture this exact draft and its computed
      // comparison, detached from undo/redo, resets and later matrix edits.
      rangeSubmitted={edits:edited,comparison:cmp};
    },'submitted-result'));
    if(rangeSubmitted){
      submitTools.append(command('hide-result','隐藏对照，继续练习',true,()=>{rangeSubmitted=null;},cmp.n?'submit-result':rangeFocus??'submit-result'));
    }
    resultHeader.append(submitTools);result.append(resultHeader);
    if(!rangeSubmitted){
      result.append(e('p',cmp.n?'提交后才显示对照结果；需要提前看参考频率，可主动打开「提示」。未填写的组合不评分，也不算作 0%。':'还没有填写任何有效牌型。先在矩阵填写至少一项。','rw-p-note'));
      return;
    }
    const assessed=rangeSubmitted.comparison;
    const assessment=e('section',null,'rw-p-range-assessment');
    assessment.setAttribute('aria-label','提交的范围对照');
    const heading=e('h4','上次提交的范围对照');
    heading.tabIndex=-1;
    heading.setAttribute('data-range-focus','submitted-result');
    const score=e('p',coverageSummary(assessed)+' · 加权绝对差 '+(assessed.mean*100).toFixed(2)+' 个百分点','rw-p-fact');
    score.setAttribute('role','status');
    assessment.append(heading,score);
    if(draftChanged)assessment.append(e('p','草稿已修改。下方仍显示上次提交的结果；重新提交才更新评分。','rw-p-warning'));
    const tabs=e('div',null,'rw-p-range-results-tabs');
    tabs.setAttribute('role','group');tabs.setAttribute('aria-label','范围对照方式');
    for(const [id,label] of [['hands','Hands · 手牌'],['summary','Summary · 摘要']]){
      const tab=btn(label,()=>{rangeResultTab=id;render();restoreFocus(id);});
      tab.setAttribute('aria-pressed',String(rangeResultTab===id));tab.setAttribute('data-range-focus',id);tabs.append(tab);
    }
    assessment.append(tabs);
    if(rangeResultTab==='summary'){
      assessment.append(e('p','覆盖按本次提交组合的到达权重统计。每个组合先求绝对差再加权，不把未填入的牌型算作错误。整类频率只对没有单独设置的组合生效。','rw-p-note'));
    }else{
      const detail=e('section',null,'rw-p-range-assessment');
      detail.id='rw-p-submitted-combos';
      detail.setAttribute('aria-label','已提交组合细节');
      detail.hidden=true;
      let opener=null;
      const points=d=>(Math.abs(d)*100).toFixed(2)+' 个百分点';
      const showCombos=(h,rows,filled,button)=>{
        opener?.setAttribute('aria-expanded','false');
        opener=button;button.setAttribute('aria-expanded','true');
        const title=e('h4',h+' · 已提交组合');title.tabIndex=-1;
        const close=btn('返回 '+h+' 对照行',()=>{
          detail.hidden=true;detail.replaceChildren();button.setAttribute('aria-expanded','false');opener=null;button.focus?.();
        });
        const label=id=>id.replace(/[shdc]/g,s=>({s:'♠',h:'♥',d:'♦',c:'♣'}[s]));
        detail.replaceChildren(title,close,e('p',rows.length+' 个已提交组合 · '+node.actions[1]+'频率；另一动作使用剩余频率。只显示参与上次评分的具体组合，不修改草稿。','rw-p-note'),
          dataTable(['具体组合','提交频率','参考频率','差值（提交 − 参考）','牌型评分权重占比','设置来源'],rows.map(c=>{
            const d=c.user-c.freq,p=Math.round(Math.abs(d)*10000);
            return [label(c.combo),pct(c.user),pct(c.freq),(p?(d>0?'偏高 ':'偏低 '):'相同 ')+points(d),pct(c.reach/filled),c.override?'单独设置':'继承整类'];
          })));
        detail.hidden=false;title.focus?.();
      };
      assessment.append(dataTable(['牌型','你的频率','已填组合参考','加权绝对差','组合细节'],[...assessed.classes].filter(([,g])=>g.user!=null).sort((a,b)=>b[1].error-a[1].error).map(([h,g])=>{
        const rows=[...g.combos.values()].filter(c=>c.combo&&c.user!=null).sort((a,b)=>Math.abs(b.user-b.freq)-Math.abs(a.user-a.freq)||a.combo.localeCompare(b.combo));
        let control='无具体组合记录';
        if(rows.length){
          const button=btn('查看 '+h+' 提交组合',()=>showCombos(h,rows,g.filled,button));
          button.setAttribute('aria-controls',detail.id);button.setAttribute('aria-expanded','false');
          control=button;
        }
        return [h,pct(g.user),pct(g.userRef),points(g.error),control];
      })),detail);
    }
    result.append(assessment);
  }
  let renderedMode=null;
  function render(){
    if(mode!==renderedMode){
      // Put the active task first in DOM/keyboard order on narrow screens.
      shell.replaceChildren(...(['play','drill','sessions','range','stats','hands','presets'].includes(mode)?[body,sidebar]:[sidebar,body]));
      renderedMode=mode;
    }
    shell.setAttribute('data-practice-view',mode);
    sidebar.replaceChildren(e('span','PRACTICE / 训练','rw-p-kicker'),...(mode==='drill'?[renderShelf()]:[]));
    for(const [id,title] of Object.entries(activeMode)){const b=btn(title,()=>{error='';navigate(id);});b.setAttribute('aria-pressed',String(mode===id));sidebar.append(b);}
    body.replaceChildren(e('div','RIVER WORKBENCH / TRAINING','rw-p-kicker'));
    if(error){const preserved=mode==='drill'&&retainedQuestionAfterDraw?(/[。！？.!?]$/.test(error)?'':'。')+'仍显示原题；新题成功载入后才替换。':'';const warning=e('p',error+preserved,'rw-p-warning');warning.setAttribute('role','alert');body.append(warning);}
    if(mode==='drill'){const storageNotice=historyNotice('drill');if(storageNotice)body.append(storageNotice);}
    if(mode==='play')renderPlay();else if(mode==='drill')renderDrill();else if(mode==='presets')renderPresets();else if(mode==='sessions')renderSessions();else if(mode==='stats')renderStats();else if(mode==='hands')renderHands();else renderRange();
  }
  function fromStudy({start=false,exact=false}={}){
    const c=currentOptions();treeContext=studyContext=null;releasePreset();trainerBoard=trainerHero='';streetPreference=false;clearQuestion();
    street=c.st.street??'preflop';nodeID=c.sid??'oop';
    if(exact){
      const origin=readRiverStudyOrigin({kind:'classic-custom-river-v1',version:c.studyResult?.version,nodeId:c.sid,config:c.st.config});
      const node=origin&&resolveRiverStudyNode(origin,c.studyResult);
      if(!node){error='原 Study 模型尚未就绪，或此节点不支持原局面训练。';open('drill');return;}
      studyContext={origin,node,solution:c.studyResult};
    }
    open('drill');if(start)return draw();
  }
  render();
  return {
    sync(){const c=currentOptions();if(!question&&!treeContext&&!studyContext&&!preset&&!busy&&!streetPreference&&c.st.street){street=c.st.street;nodeID=c.sid??'oop';}render();},
    fromStudy,
    fromTreeRange({node,solution}){
      rangeTree=practiceMultiRangeContext(node,solution);
      open('range');
      body.querySelector('[data-range-focus="multi-title"]')?.focus?.();
    },
    releaseTreeRange(){rangeTree=null;},
    fromTree({node,solution}){studyContext=null;releasePreset();trainerBoard=trainerHero='';clearQuestion();street='river';treeContext={node:normalizePracticeTree(node),solution,origin:captureRiverTreeOrigin(node,solution)};open('drill');drawTree();},
    fromJointNode({node,solution,origin}){
      treeContext=studyContext=null;releasePreset();trainerBoard=trainerHero='';clearQuestion();
      if(resolveJointStudyNode(origin,solution)!==node){error='原联合求解局面或路径无法核对。';open('drill');return;}
      street=node.street;const normalized=normalizePracticeTree(node);
      treeContext={node:{...normalized,hands:normalized.hands.filter(validJointHand)},solution,origin:readJointStudyOrigin(origin)};
      open('drill');drawTree();
    },
    open,
  };
}

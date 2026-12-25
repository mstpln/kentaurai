import {readFileSync} from 'node:fs';
// Allowlist report fields; no raw payload, credentials, or request details in logs.
let raw;try{raw=JSON.parse(readFileSync(process.env.REPORT_FILE,'utf8'));}catch{console.log(JSON.stringify({event:'production_round_export_verification',httpStatus:Number(process.env.REPORT_STATUS),error:'non_json_response'}));process.exit(1);}
const fields=['deploymentSha','target','lookupRowsRead','httpStatus','collectionStatus','firstIncomplete','firstReason','missing','bytes','receivedBytes','rowsRead','rowsWritten','statements','durationMs','overloadRetries','legs','entries','horseForm','driverForm','trainerForm','sections','passed','error'];
const report=Object.fromEntries(fields.filter(key=>Object.hasOwn(raw,key)).map(key=>[key,raw[key]]));
console.log(JSON.stringify({event:'production_round_export_verification',...report}));
if(process.env.REPORT_STATUS!=='200'||report.passed!==true||report.deploymentSha!==process.env.GITHUB_SHA||report.target?.game!=='V75'||report.target?.date!=='2026-12-26'||report.collectionStatus!=='complete'||report.bytes!==report.receivedBytes||report.rowsWritten!==0||report.sections!==17)process.exitCode=1;

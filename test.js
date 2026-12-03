const fs = require('fs');
var window = global;
var document = {
  getElementById: () => null,
  createElement: () => ({className:"", textContent:"", appendChild:()=>{}})
};
var $ = () => null;

eval(fs.readFileSync('finance.js', 'utf8') + '\nwindow.Finance = Finance;');

const inputs = {M:1,R:1000,VC:500,FC:200,BS_CASH:100,BS_INV:100,BS_AR:100,BS_AP:100,BS_EQ:100,arAgeing:{},apAgeing:{}};
const report = window.Finance.computeReport(inputs);

try {
  window.Finance.computeBreakEvenDays(report);
  console.log('computeBreakEvenDays OK');
} catch(e) {
  console.error('computeBreakEvenDays ERROR', e);
}

try {
  window.Finance.computeWCCycle(report, {INTm: report.monthly.INTm});
  console.log('computeWCCycle OK');
} catch(e) {
  console.error('computeWCCycle ERROR', e);
}

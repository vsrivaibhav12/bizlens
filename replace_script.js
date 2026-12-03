const fs = require('fs');
let code = fs.readFileSync('bizlens-app.js', 'utf8');

code = code.replace(/const openPriorPeriodModal = \(\) => {[\s\S]*?const num = existing\.length \+ 1;/, 
`const openPriorPeriodModal = (editIndex = null) => {
  const c = getClient();
  if (!c) return;
  const existing = c.inputs?.priorPeriods || [];
  
  if (editIndex && typeof editIndex !== 'number') editIndex = null;
  const isEditing = editIndex !== null && editIndex >= 0 && editIndex < existing.length;
  
  if (!isEditing && existing.length >= 12) { UI.toast('Maximum 12 prior periods allowed', 'info'); return; }

  const pd = isEditing ? existing[editIndex] : {};
  const pv = (key, altKey) => pd[key] !== undefined ? pd[key] : (altKey && pd[altKey] !== undefined ? pd[altKey] : '');

  const num = isEditing ? editIndex + 1 : existing.length + 1;
  const defaultName = isEditing ? pv('periodName', 'name') : 'Period ' + num;`);

code = code.replace('<div class="h">Prior Period ${num} — Full Data Entry</div>', 
  '<div class="h">${isEditing ? \\'Edit Period: \\' + defaultName : \\'Prior Period \\' + num + \\' — Full Data Entry\\'}</div>');

code = code.replace(/const gs = id => q\(id\)\?\.value\?\.trim\(\) \|\| '';\s*\/\/ ── Auto-sum VC/,
`const gs = id => q(id)?.value?.trim() || '';

  if (isEditing) {
    q('ppName').value = pv('periodName', 'name');
    q('ppM').value = pv('M');
    q('ppR').value = pv('R'); q('ppOI').value = pv('OI'); q('ppINV').value = pv('INV'); q('ppNC').value = pv('NC');
    q('ppDM').value = pv('DM'); q('ppDL').value = pv('DL'); q('ppPKG').value = pv('PKG'); q('ppOVC').value = pv('OVC');
    q('ppVC').value = pv('VC'); q('ppPUR').value = pv('PUR');
    q('ppRent').value = pv('RENT'); q('ppSal').value = pv('SAL'); q('ppUtil').value = pv('UTIL'); q('ppMktg').value = pv('MKTG'); q('ppAdmin').value = pv('ADMIN');
    q('ppFC').value = pv('FC'); q('ppINT').value = pv('INT'); q('ppTP').value = pv('TP');
    if (q('ppFcIncludesInt')) q('ppFcIncludesInt').checked = pv('FC_INCLUDES_INT') === true || pv('FC_INCLUDES_INT') === 'yes' || pv('FC_INCLUDES_INT') === 'true';
    
    q('ppCash').value = pv('BS_CASH', 'bsCash'); q('ppBsInv').value = pv('BS_INV', 'bsInv'); q('ppAR').value = pv('BS_AR', 'bsAR');
    q('ppOtherCA').value = pv('BS_OTHER_CA', 'bsOtherCA'); q('ppLoansAdv').value = pv('BS_LOANS_ADV', 'bsLoansAdv'); q('ppRFA').value = pv('REALISABLE_FA', 'realisableFA');
    q('ppAP').value = pv('BS_AP', 'bsAP'); q('ppCLX').value = pv('BS_CLX', 'bsCLX'); q('ppSTB').value = pv('BS_STB', 'bsSTB'); q('ppLTB').value = pv('BS_LTB', 'bsLTB');
    q('ppOtherLiab').value = pv('BS_OTHER_LIAB', 'bsOtherLiab'); q('ppEQ').value = pv('BS_EQ', 'bsEQ');
    
    q('ppAR030').value = pv('AR_0_30'); q('ppAR3160').value = pv('AR_31_60'); q('ppAR6190').value = pv('AR_61_90'); q('ppAR90').value = pv('AR_90P');
    q('ppAP030').value = pv('AP_0_30'); q('ppAP3160').value = pv('AP_31_60'); q('ppAP6190').value = pv('AP_61_90'); q('ppAP90').value = pv('AP_90P');
    
    q('ppTopCust').value = pv('TOP_CUST_PCT'); q('ppTopSupp').value = pv('TOP_SUPP_PCT');
    
    if (pv('VC')) q('ppVC')._manualOverride = true;
    if (pv('FC')) q('ppFC')._manualOverride = true;
  }

  // ── Auto-sum VC`);

code = code.replace('<button class="btn" id="savePrior">💾 Save Period</button>',
  '<button class="btn" id="savePrior">💾 ${isEditing ? \\'Update Period\\' : \\'Save Period\\'}</button>');

code = code.replace(/if \(!c\.inputs\.priorPeriods\) c\.inputs\.priorPeriods = \[\];[\s\S]*?UI\.toast\('Period ' \+ pp\.periodName \+ ' saved', 'success'\);\s*}\);/,
`if (!c.inputs.priorPeriods) c.inputs.priorPeriods = [];
    if (isEditing) {
      c.inputs.priorPeriods[editIndex] = { ...c.inputs.priorPeriods[editIndex], ...pp };
      const legacyKeys = ['name', 'M', 'R', 'VC', 'FC', 'PUR', 'INT', 'INV', 'OI', 'NC', 
                          'bsCash', 'bsInv', 'bsAR', 'bsOtherCA', 'bsLoansAdv', 'bsAP', 
                          'bsCLX', 'bsSTB', 'bsLTB', 'bsOtherLiab', 'bsEQ', 'realisableFA',
                          'topCustPct', 'topSuppPct'];
      legacyKeys.forEach(k => delete c.inputs.priorPeriods[editIndex][k]);
    } else {
      c.inputs.priorPeriods.push(pp);
      if (c.inputs.priorPeriods.length > 12) c.inputs.priorPeriods = c.inputs.priorPeriods.slice(-12);
    }
    saveData();
    renderPriorPeriodChips();
    close();
    UI.toast('Period ' + pp.periodName + (isEditing ? ' updated' : ' saved'), 'success');
  });`);

code = code.replace(/editBtn\.onclick = \(\) => openEditPriorPeriodModal\(i\);/,
  'editBtn.onclick = () => openPriorPeriodModal(i);');

fs.writeFileSync('bizlens-app.js', code);
console.log('Update complete');

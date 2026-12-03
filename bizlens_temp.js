const openPriorPeriodModal = () => {
  const c = getClient();
  if (!c) return;
  const existing = c.inputs?.priorPeriods || [];
  if (existing.length >= 12) { UI.toast('Maximum 12 prior periods allowed', 'info'); return; }

  const num = existing.length + 1;
  const modal = document.createElement('div');
  modal.className = 'modal';
  modal.style.display = 'flex';

  modal.innerHTML = `
    <div class="modal-backdrop"></div>
    <div class="modal-content modal-lg" style="max-height:94vh;overflow-y:auto;display:flex;flex-direction:column;">
      <div class="modal-header" style="flex-shrink:0;">
        <div>
          <div class="h">Prior Period ${num} â€” Full Data Entry</div>
          <div class="muted small">Enter the same figures as the main input form. All fields are identical.</div>
        </div>
        <button class="modal-close" id="closePriorModal">&times;</button>
      </div>

      <div class="modal-body" style="flex:1;overflow-y:auto;">

        <!-- SECTION: Period & Identity -->
        <div class="pp-section-head">ðŸ“… Period</div>
        <div class="prior-modal-grid mt8">
          <div><label>Period Name *</label><input id="ppName" placeholder="e.g. Jan 2025"></div>
          <div><label>Duration (months)</label><input id="ppM" value="1" type="number" min="1" max="12"></div>
        </div>

        <!-- SECTION: Revenue -->
        <div class="pp-section-head mt14">ðŸ’° Revenue</div>
        <div class="prior-modal-grid mt8">
          <div><label>Sales / Revenue (â‚¹) *</label><input id="ppR" placeholder="Required" class="pp-highlight"></div>
          <div><label>Other Income (â‚¹)</label><input id="ppOI" placeholder="0"></div>
          <div><label>Inventory Change (â‚¹)</label><input id="ppINV" placeholder="0"></div>
          <div><label>Non-Cash Items (â‚¹)</label><input id="ppNC" placeholder="0"></div>
        </div>

        <!-- SECTION: Variable Costs -->
        <div class="pp-section-head mt14">ðŸ“¦ Variable Costs (â‚¹, period totals)</div>
        <div class="prior-modal-grid mt8">
          <div><label>Direct Materials</label><input id="ppDM" class="pp-vc-item" placeholder="0"></div>
          <div><label>Direct Labour</label><input id="ppDL" class="pp-vc-item" placeholder="0"></div>
          <div><label>Packaging</label><input id="ppPKG" class="pp-vc-item" placeholder="0"></div>
          <div><label>Other Variable</label><input id="ppOVC" class="pp-vc-item" placeholder="0"></div>
          <div><label>Total VC</label><input id="ppVC" placeholder="0" class="pp-computed" readonly title="Auto-summed from above. Override by typing directly."></div>
          <div><label>Purchases (â‚¹)</label><input id="ppPUR" placeholder="0"></div>
        </div>

        <!-- SECTION: Fixed Costs -->
        <div class="pp-section-head mt14">ðŸ¢ Fixed Costs (â‚¹, period totals)</div>
        <div class="prior-modal-grid mt8">
          <div><label>Rent</label><input id="ppRent" class="pp-fc-item" placeholder="0"></div>
          <div><label>Salaries</label><input id="ppSal" class="pp-fc-item" placeholder="0"></div>
          <div><label>Utilities</label><input id="ppUtil" class="pp-fc-item" placeholder="0"></div>
          <div><label>Marketing</label><input id="ppMktg" class="pp-fc-item" placeholder="0"></div>
          <div><label>Admin & Other</label><input id="ppAdmin" class="pp-fc-item" placeholder="0"></div>
          <div><label>Total FC</label><input id="ppFC" placeholder="0" class="pp-computed" readonly title="Auto-summed from above. Override by typing directly."></div>
          <div><label>Interest (â‚¹, period total)</label><input id="ppINT" placeholder="0"></div>
          <div><label>Target Profit (â‚¹)</label><input id="ppTP" placeholder="0"></div>
        </div>

        <!-- Interest toggle -->
        <div class="pp-toggle-row mt10">
          <label class="pp-toggle-label">
            <input type="checkbox" id="ppFcIncludesInt">
            Interest is already included in Fixed Costs above
          </label>
        </div>

        <!-- LIVE P&L CHECK -->
        <div class="pp-pl-check mt14" id="ppPLCheck">
          <div class="pp-pl-check-title">ðŸ“Š Live P&amp;L Check</div>
          <div class="pp-pl-check-grid" id="ppPLGrid">
            <div class="pp-pl-row"><span>Sales</span><span id="ppChkR">â€”</span></div>
            <div class="pp-pl-row pp-pl-indent"><span>â€” Variable Costs</span><span id="ppChkVC">â€”</span></div>
            <div class="pp-pl-row pp-pl-bold"><span>= Contribution</span><span id="ppChkCM">â€”</span></div>
            <div class="pp-pl-row pp-pl-indent"><span>â€” Fixed Costs</span><span id="ppChkFC">â€”</span></div>
            <div class="pp-pl-row pp-pl-bold pp-pl-result" id="ppChkProfitRow"><span>= Operating Profit</span><span id="ppChkProfit">â€”</span></div>
            <div class="pp-pl-row pp-pl-meta"><span>CM %</span><span id="ppChkCMPct">â€”</span></div>
            <div class="pp-pl-row pp-pl-meta"><span>Break-Even (monthly)</span><span id="ppChkBE">â€”</span></div>
            <div class="pp-pl-row pp-pl-meta"><span>Margin of Safety %</span><span id="ppChkMoS">â€”</span></div>
          </div>
        </div>

        <!-- SECTION: Balance Sheet -->
        <div class="pp-section-head mt14">ðŸ¦ Balance Sheet (end of period)</div>
        <div class="pp-bs-grid mt8">
          <div class="pp-bs-col">
            <div class="pp-bs-sub">Assets</div>
            <div><label>Cash & Bank (â‚¹)</label><input id="ppCash" placeholder="0"></div>
            <div><label>Inventory (â‚¹)</label><input id="ppBsInv" placeholder="0"></div>
            <div><label>Receivables / AR (â‚¹)</label><input id="ppAR" placeholder="0" class="pp-ageing-total"></div>
            <div><label>Other Current Assets (â‚¹)</label><input id="ppOtherCA" placeholder="0"></div>
            <div><label>Loans & Advances (â‚¹)</label><input id="ppLoansAdv" placeholder="0"></div>
            <div><label>Realisable Fixed Assets (â‚¹)</label><input id="ppRFA" placeholder="0"></div>
          </div>
          <div class="pp-bs-col">
            <div class="pp-bs-sub">Liabilities & Equity</div>
            <div><label>Payables / AP (â‚¹)</label><input id="ppAP" placeholder="0" class="pp-ageing-total"></div>
            <div><label>Other Current Liab (â‚¹)</label><input id="ppCLX" placeholder="0"></div>
            <div><label>Short-term Borrowings (â‚¹)</label><input id="ppSTB" placeholder="0"></div>
            <div><label>Long-term Borrowings (â‚¹)</label><input id="ppLTB" placeholder="0"></div>
            <div><label>Other Liabilities (â‚¹)</label><input id="ppOtherLiab" placeholder="0"></div>
            <div><label>Equity / Net Worth (â‚¹)</label><input id="ppEQ" placeholder="0"></div>
          </div>
        </div>

        <!-- AR Ageing -->
        <div class="pp-section-head mt14">ðŸ“‹ Receivables Ageing (â‚¹)</div>
        <div class="prior-modal-grid mt8">
          <div><label>0-30 days</label><input id="ppAR030" class="pp-ar-age" placeholder="0"></div>
          <div><label>31-60 days</label><input id="ppAR3160" class="pp-ar-age" placeholder="0"></div>
          <div><label>61-90 days</label><input id="ppAR6190" class="pp-ar-age" placeholder="0"></div>
          <div><label>90+ days</label><input id="ppAR90" class="pp-ar-age" placeholder="0"></div>
        </div>
        <div class="pp-ageing-check" id="ppARCheck"><span>Ageing total: <strong id="ppARAgeSum">â‚¹0</strong></span><span id="ppARCheckMsg" class="pp-ageing-ok">âœ“ Matches AR balance</span></div>

        <!-- AP Ageing -->
        <div class="pp-section-head mt10">ðŸ“‹ Payables Ageing (â‚¹)</div>
        <div class="prior-modal-grid mt8">
          <div><label>0-30 days</label><input id="ppAP030" class="pp-ap-age" placeholder="0"></div>
          <div><label>31-60 days</label><input id="ppAP3160" class="pp-ap-age" placeholder="0"></div>
          <div><label>61-90 days</label><input id="ppAP6190" class="pp-ap-age" placeholder="0"></div>
          <div><label>90+ days</label><input id="ppAP90" class="pp-ap-age" placeholder="0"></div>
        </div>
        <div class="pp-ageing-check" id="ppAPCheck"><span>Ageing total: <strong id="ppAPAgeSum">â‚¹0</strong></span><span id="ppAPCheckMsg" class="pp-ageing-ok">âœ“ Matches AP balance</span></div>

        <!-- Concentration -->
        <div class="pp-section-head mt14">ðŸŽ¯ Concentration</div>
        <div class="prior-modal-grid mt8">
          <div><label>Top Customer % of Sales</label><input id="ppTopCust" placeholder="0" type="number" min="0" max="100"></div>
          <div><label>Top Supplier % of Purchases</label><input id="ppTopSupp" placeholder="0" type="number" min="0" max="100"></div>
        </div>

      </div><!-- /modal-body -->

      <div class="modal-footer" style="flex-shrink:0;">
        <button class="btn btn-ghost" id="cancelPrior">Cancel</button>
        <button class="btn" id="savePrior">ðŸ’¾ Save Period</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const q = id => modal.querySelector('#' + id);
  const g = id => Finance.toNum(q(id)?.value || 0);
  const gs = id => q(id)?.value?.trim() || '';

  // â”€â”€ Auto-sum VC â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const ppVCIds = ['ppDM','ppDL','ppPKG','ppOVC'];
  const updatePPVC = () => {
    const sum = ppVCIds.reduce((s,id) => s + g(id), 0);
    const el = q('ppVC'); if (el && !el._manualOverride) el.value = sum || '';
    updatePLCheck();
  };
  ppVCIds.forEach(id => q(id)?.addEventListener('input', updatePPVC));
  q('ppVC')?.addEventListener('input', () => { q('ppVC')._manualOverride = true; updatePLCheck(); });

  // â”€â”€ Auto-sum FC â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const ppFCIds = ['ppRent','ppSal','ppUtil','ppMktg','ppAdmin'];
  const updatePPFC = () => {
    const sum = ppFCIds.reduce((s,id) => s + g(id), 0);
    const el = q('ppFC'); if (el && !el._manualOverride) el.value = sum || '';
    updatePLCheck();
  };
  ppFCIds.forEach(id => q(id)?.addEventListener('input', updatePPFC));
  q('ppFC')?.addEventListener('input', () => { q('ppFC')._manualOverride = true; updatePLCheck(); });

  // â”€â”€ Live P&L Check â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const fmt = n => 'â‚¹' + Math.round(n).toLocaleString('en-IN');
  const fmtPct = n => isFinite(n) ? (n*100).toFixed(1)+'%' : 'â€”';

  const updatePLCheck = () => {
    const R   = g('ppR');
    const VC  = g('ppVC');
    const fcRaw = g('ppFC');
    const INT = g('ppINT');
    const M   = Math.max(1, g('ppM') || 1);
    const fcInclInt = q('ppFcIncludesInt')?.checked || false;
    const FC  = fcInclInt ? fcRaw : fcRaw + INT;

    const contrib = R - VC;
    const opProfit = contrib - FC;
    const cmPct = R > 0 ? contrib / R : 0;
    const beSales = cmPct > 0 ? FC / cmPct : null;
    const mos = beSales != null && R > 0 ? (R - beSales) : null;
    const mosPct = R > 0 && mos != null ? mos / R : null;

    const setText = (id, val) => { const el = q(id); if(el) el.textContent = val; };
    setText('ppChkR',      R  > 0 ? fmt(R)       : 'â€”');
    setText('ppChkVC',     VC > 0 ? fmt(VC)       : 'â€”');
    setText('ppChkCM',     R  > 0 ? fmt(contrib)  : 'â€”');
    setText('ppChkFC',     FC > 0 ? fmt(FC)       : 'â€”');
    setText('ppChkProfit', R  > 0 ? fmt(opProfit) : 'â€”');
    setText('ppChkCMPct',  R  > 0 ? fmtPct(cmPct) : 'â€”');
    setText('ppChkBE',     beSales != null ? fmt(beSales / M) + '/mo' : 'â€”');
    setText('ppChkMoS',    mosPct  != null ? fmtPct(mosPct)  : 'â€”');

    const profitRow = q('ppChkProfitRow');
    if (profitRow && R > 0) {
      profitRow.style.color = opProfit >= 0 ? 'var(--teal)' : 'var(--rose)';
    }
  };

  // Trigger on any revenue/cost field
  ['ppR','ppINT','ppFcIncludesInt','ppM'].forEach(id => q(id)?.addEventListener(id === 'ppFcIncludesInt' ? 'change' : 'input', () => updatePLCheck()));
  updatePLCheck();

  // â”€â”€ Ageing checks â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const updateAgeCheck = (ageIds, sumId, msgId, balanceId) => {
    const ageSum = ageIds.reduce((s,id) => s + g(id), 0);
    const balance = g(balanceId);
    const sumEl = q(sumId); if(sumEl) sumEl.textContent = fmt(ageSum);
    const msgEl = q(msgId);
    if (!msgEl) return;
    if (ageSum === 0) { msgEl.textContent = ''; msgEl.className = 'pp-ageing-ok'; return; }
    const diff = Math.abs(ageSum - balance);
    if (diff < 1) {
      msgEl.textContent = 'âœ“ Matches balance'; msgEl.className = 'pp-ageing-ok';
    } else {
      msgEl.textContent = 'âš  Differs by â‚¹' + Math.round(diff).toLocaleString('en-IN') + ' from AR/AP field above';
      msgEl.className = 'pp-ageing-warn';
    }
  };

  const AR_AGE_IDS = ['ppAR030','ppAR3160','ppAR6190','ppAR90'];
  const AP_AGE_IDS = ['ppAP030','ppAP3160','ppAP6190','ppAP90'];
  AR_AGE_IDS.forEach(id => q(id)?.addEventListener('input', () => updateAgeCheck(AR_AGE_IDS,'ppARAgeSum','ppARCheckMsg','ppAR')));
  AP_AGE_IDS.forEach(id => q(id)?.addEventListener('input', () => updateAgeCheck(AP_AGE_IDS,'ppAPAgeSum','ppAPCheckMsg','ppAP')));
  q('ppAR')?.addEventListener('input', () => updateAgeCheck(AR_AGE_IDS,'ppARAgeSum','ppARCheckMsg','ppAR'));
  q('ppAP')?.addEventListener('input', () => updateAgeCheck(AP_AGE_IDS,'ppAPAgeSum','ppAPCheckMsg','ppAP'));

  // â”€â”€ Save â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const close = () => modal.remove();
  q('closePriorModal').addEventListener('click', close);
  modal.querySelector('.modal-backdrop').addEventListener('click', close);
  q('cancelPrior').addEventListener('click', close);

  q('savePrior').addEventListener('click', () => {
    if (g('ppR') <= 0) { UI.toast('Sales is required', 'error'); return; }

    const arSum = AR_AGE_IDS.reduce((s,id) => s + g(id), 0);
    const apSum = AP_AGE_IDS.reduce((s,id) => s + g(id), 0);

    const pp = {
      periodName: gs('ppName') || ('Period ' + num),
      M: Math.max(1, g('ppM') || 1),
      R: g('ppR'), VC: g('ppVC'), FC: g('ppFC'),
      PUR: g('ppPUR'), INT: g('ppINT'), INV: g('ppINV'),
      OI: g('ppOI'), NC: g('ppNC'), TP: g('ppTP'),
      FC_INCLUDES_INT: q('ppFcIncludesInt')?.checked || false,
      DM: g('ppDM'), DL: g('ppDL'), PKG: g('ppPKG'), OVC: g('ppOVC'),
      RENT: g('ppRent'), SAL: g('ppSal'), UTIL: g('ppUtil'), MKTG: g('ppMktg'), ADMIN: g('ppAdmin'),
      BS_CASH: g('ppCash'), BS_INV: g('ppBsInv'), BS_AR: g('ppAR'),
      BS_OTHER_CA: g('ppOtherCA'), BS_LOANS_ADV: g('ppLoansAdv'),
      BS_AP: g('ppAP'), BS_CLX: g('ppCLX'), BS_STB: g('ppSTB'), BS_LTB: g('ppLTB'),
      BS_OTHER_LIAB: g('ppOtherLiab'), BS_EQ: g('ppEQ'), REALISABLE_FA: g('ppRFA'),
      AR_AGEING_AVAIL: arSum > 0 ? 'yes' : 'no',
      AR_0_30: g('ppAR030'), AR_31_60: g('ppAR3160'), AR_61_90: g('ppAR6190'), AR_90P: g('ppAR90'),
      AP_AGEING_AVAIL: apSum > 0 ? 'yes' : 'no',
      AP_0_30: g('ppAP030'), AP_31_60: g('ppAP3160'), AP_61_90: g('ppAP6190'), AP_90P: g('ppAP90'),
      TOP_CUST_PCT: g('ppTopCust') || null, TOP_SUPP_PCT: g('ppTopSupp') || null,
    };

    if (!c.inputs.priorPeriods) c.inputs.priorPeriods = [];
    c.inputs.priorPeriods.push(pp);
    if (c.inputs.priorPeriods.length > 12) c.inputs.priorPeriods = c.inputs.priorPeriods.slice(-12);
    saveData();
    renderPriorPeriodChips();
    close();
    UI.toast('Period ' + pp.periodName + ' saved', 'success');
  });
};

const openEditPriorPeriodModal = (idx) => {
  const c = getClient();
  if (!c || !c.inputs.priorPeriods || !c.inputs.priorPeriods[idx]) return;

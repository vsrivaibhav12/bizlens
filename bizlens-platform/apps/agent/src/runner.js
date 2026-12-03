import { config } from './config.js';
import { api, runSync } from './sync.js';

export const DISCONNECTED = 'Disconnected from BizLens. Pair this company again.';

/**
 * Runs the sync for every paired company, one at a time (Tally answers one heavy request well, not two).
 * Each company keeps its own state, so one failing or disconnected company never stops the others.
 */
export function createRunner({ sync = runSync, log = () => {}, now = () => Date.now() } = {}) {
  const states = new Map();
  let chain = Promise.resolve();
  const stateOf = (co) => {
    if (!states.has(co.tallyCompany)) states.set(co.tallyCompany, { tallyCompany: co.tallyCompany, running: false, queued: false, lastRun: null, lastResult: 'not run yet', lastError: null, log: [] });
    return states.get(co.tallyCompany);
  };
  const say = (st, m) => { const line = `${new Date().toLocaleTimeString()}  ${m}`; st.log.push(line); if (st.log.length > 40) st.log.shift(); log(`[${st.tallyCompany}] ${m}`); };

  function run(co, reason) {
    const st = stateOf(co);
    if (st.running || st.queued) return chain;
    st.queued = true;
    chain = chain.then(async () => {
      st.queued = false; st.running = true;
      say(st, `Sync started (${reason})`);
      try {
        const r = await sync({ company: co, log: (m) => say(st, m) });
        st.lastResult = `OK — ${r.note}`; st.lastError = null;
      } catch (e) {
        st.lastResult = 'failed';
        st.lastError = e.status === 401 ? DISCONNECTED : String(e.message ?? e);
        say(st, `Sync failed: ${st.lastError}`);
      } finally { st.running = false; st.lastRun = new Date().toISOString(); }
    });
    return chain;
  }

  async function tick() {
    for (const co of config.companies) {
      const st = stateOf(co);
      try {
        const p = await api('/api/agent/poll', undefined, { token: co.agentToken });
        const age = p.lastSyncAt ? (now() - Date.parse(p.lastSyncAt)) / 60000 : Infinity;
        if (p.syncRequested) run(co, 'requested from BizLens');
        else if (age >= config.syncEveryMinutes) run(co, 'schedule');
        else if (!st.running && (st.lastError === DISCONNECTED || st.lastError?.startsWith('Cannot reach'))) st.lastError = null;
      } catch (e) {
        if (!st.running) st.lastError = e.status === 401 ? DISCONNECTED : `Cannot reach BizLens: ${e.message}`;
      }
    }
  }
  return { states, run, tick, idle: async () => { let c; do { c = chain; await c; } while (c !== chain); } };
}

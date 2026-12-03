import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import { XmlStream, ChunkDecoder } from '../xml-stream.js';
import { config } from '../config.js';

export class TallyError extends Error {
  // unreachable | timeout | too_large | http | rejected | empty | cut_off | cancelled | invalid
  constructor(message, kind, extra = {}) { super(message); this.name = 'TallyError'; this.kind = kind; Object.assign(this, extra); }
  get retryableBySplitting() { return ['timeout', 'too_large', 'cut_off', 'empty'].includes(this.kind); }
}

/**
 * Read-only Tally HTTP/XML client. Responses are parsed incrementally and records are
 * handed to the caller batch-by-batch so a slow consumer applies backpressure to Tally.
 * No response bytes or accounting data are written to disk.
 */
export class TallyClient {
  constructor({ url = config.tallyUrl, idleTimeoutMs = config.idleTimeoutMs, totalTimeoutMs = config.totalTimeoutMs, maxBytes = config.maxResponseBytes } = {}) {
    this.url = url;
    this.idleTimeoutMs = idleTimeoutMs;
    this.totalTimeoutMs = totalTimeoutMs;
    this.maxBytes = maxBytes;
    this.tail = Promise.resolve();
    this.activeReq = null;
    this.cancelled = false;
  }

  cancel() {
    this.cancelled = true;
    try { this.activeReq?.destroy(new TallyError('Request cancelled by the connected application.', 'cancelled')); } catch { /* already closed */ }
  }

  request(opts) {
    const run = this.tail.then(() => this._request(opts));
    this.tail = run.catch(() => {});
    return run;
  }

  async _request({ requestXml, records, onRecord, onStructural, onProgress }) {
    if (this.cancelled) throw new TallyError('Request cancelled.', 'cancelled');
    const started = Date.now();
    let status = null;
    let lineError = null;
    let bytes = 0;
    const hash = createHash('sha256');
    const batch = [];
    const xml = new XmlStream({
      records: [...records, 'LINEERROR', 'STATUS'],
      onRecord: (node) => batch.push(node),
      onStructural: (name, text) => {
        if (name === 'LINEERROR') lineError = text;
        else if (name === 'STATUS') status = text;
        else if (onStructural) onStructural(name, text);
      }
    });
    const decoder = new ChunkDecoder();
    const u = new URL(this.url);
    const mod = u.protocol === 'https:' ? https : http;
    if (!['http:', 'https:'].includes(u.protocol)) throw new TallyError('The configured Tally address must use HTTP or HTTPS.', 'invalid');
    const body = Buffer.from(requestXml, 'utf8');

    const drainBatch = async () => {
      while (batch.length) {
        const nodes = batch.splice(0, batch.length);
        for (const node of nodes) {
          if (this.cancelled) throw new TallyError('Request cancelled.', 'cancelled');
          if (onRecord) await onRecord(node);
        }
      }
    };

    try {
      await new Promise((resolve, reject) => {
        let finished = false;
        let response = null;
        let totalTimer = null;
        const cleanup = () => { if (totalTimer) clearTimeout(totalTimer); };
        const fail = (error) => {
          if (finished) return;
          finished = true;
          cleanup();
          try { response?.destroy(); } catch { /* ignore */ }
          try { req.destroy(); } catch { /* ignore */ }
          reject(error);
        };

        const req = mod.request({
          hostname: u.hostname,
          port: u.port || (u.protocol === 'https:' ? 443 : 80),
          path: `${u.pathname || '/'}${u.search}`,
          method: 'POST',
          headers: {
            'Content-Type': 'text/xml; charset=utf-8',
            'Content-Length': body.length,
            Accept: 'application/xml, text/xml, */*'
          }
        }, (res) => {
          response = res;
          if (res.statusCode !== 200) {
            let snippet = '';
            res.on('data', (chunk) => { if (snippet.length < 1200) snippet += chunk.toString('utf8').slice(0, 1200 - snippet.length); });
            res.on('end', () => fail(new TallyError(`Tally answered with HTTP ${res.statusCode}.`, 'http', { snippet })));
            return;
          }

          let pendingData = Promise.resolve();
          res.on('data', (chunk) => {
            // Pause immediately. Chain chunk processing because Node's EventEmitter does
            // not await async data handlers; the end event must wait for the final batch.
            res.pause();
            pendingData = pendingData.then(async () => {
              if (finished) return;
              bytes += chunk.length;
              if (bytes > this.maxBytes) throw new TallyError(`Tally's response exceeded the configured ${Math.round(this.maxBytes / 1048576)} MB limit.`, 'too_large');
              hash.update(chunk);
              xml.write(decoder.decode(chunk));
              await drainBatch();
              if (onProgress) onProgress(bytes);
              if (!finished && !this.cancelled) res.resume();
            }).catch((error) => {
              fail(error instanceof TallyError ? error : new TallyError(`Tally's response could not be processed: ${error.message}`, 'invalid_response'));
            });
          });
          res.on('end', () => {
            pendingData.then(async () => {
              if (finished) return;
              xml.write(decoder.flush());
              await drainBatch();
              xml.end();
              if (xml.mismatches > 0) throw new TallyError('Tally returned XML with mismatched element tags.', 'invalid_response');
              if (bytes === 0) throw new TallyError('Tally returned an empty response.', 'empty');
              if (lineError || status === '0') throw new TallyError(`Tally refused the request: ${lineError || 'status 0'}`, 'rejected', { snippet: lineError });
              finished = true;
              cleanup();
              resolve();
            }).catch((error) => fail(error instanceof TallyError ? error : new TallyError(`Tally's response could not be processed: ${error.message}`, 'invalid_response')));
          });
          res.on('aborted', () => fail(new TallyError('Tally closed the connection before its response finished.', 'cut_off')));
          res.on('error', (error) => fail(new TallyError(`Connection to Tally broke: ${error.message}`, 'cut_off')));
        });

        this.activeReq = req;
        req.setTimeout(this.idleTimeoutMs, () => fail(new TallyError(`Tally did not respond for ${Math.round(this.idleTimeoutMs / 1000)} seconds.`, 'timeout')));
        totalTimer = setTimeout(() => fail(new TallyError(`Tally took longer than ${Math.round(this.totalTimeoutMs / 60000)} minutes to answer one request.`, 'timeout')), this.totalTimeoutMs);
        req.on('error', (error) => {
          if (error instanceof TallyError) return fail(error);
          if (error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND') {
            return fail(new TallyError(`Cannot reach Tally at ${this.url}. Open TallyPrime and check its HTTP/server connection.`, 'unreachable'));
          }
          fail(new TallyError(`Connection to Tally failed: ${error.message}`, error.code === 'ECONNRESET' ? 'cut_off' : 'unreachable'));
        });
        req.end(body);
      });
    } finally {
      this.activeReq = null;
    }

    return {
      bytes,
      ms: Date.now() - started,
      sha256: hash.digest('hex'),
      records: xml.recordsEmitted,
      structural: xml.structural,
      mismatches: xml.mismatches
    };
  }
}

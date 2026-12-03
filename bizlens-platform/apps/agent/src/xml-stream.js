// Streaming XML reader tuned for Tally exports.
//  - Works on chunks, so memory stays flat no matter how large the response is.
//  - Builds a small tree ONLY for "record" elements (VOUCHER, LEDGER, ...) and hands each
//    one to a callback the moment it closes. Nothing else is kept.
//  - Tolerates what Tally really sends: control-character references such as &#4;,
//    CRLF line endings, lower-case <n> tags, UTF-16 output.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s) {
  if (s.indexOf('&') === -1) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, g) => {
    if (g[0] === '#') {
      const code = g[1] === 'x' || g[1] === 'X' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      // Tally writes things like &#4; which XML 1.0 forbids. Drop them instead of failing.
      if (!Number.isFinite(code) || code === 0 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) return '';
      if (code > 0x10ffff) return '';
      return String.fromCodePoint(code);
    }
    return ENTITIES[g] ?? m;
  });
}

export class Node {
  constructor(name, attrs) { this.name = name; this.attrs = attrs; this.text = ''; this.children = []; }
  child(name) { for (const c of this.children) if (c.name === name) return c; return null; }
  kids(name) { return this.children.filter((c) => c.name === name); }
  val(name) { const c = this.child(name); return c ? c.text : undefined; }
  attr(name) { return this.attrs ? this.attrs[name] : undefined; }
}

function parseAttrs(s) {
  const attrs = {};
  const re = /([^\s=\/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) attrs[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  return attrs;
}

function quotesBalanced(s) {
  let q = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 34) q ^= 1;
  return q === 0;
}

/**
 * @param {Object} opts
 * @param {Iterable<string>} opts.records  element names built as trees and emitted when closed
 * @param {(node:Node)=>void} opts.onRecord
 * @param {(name:string, text:string)=>void} [opts.onStructural]  record-named element with no children
 *        (Tally's company info block contains <VOUCHER>17</VOUCHER>, which is a count, not a voucher)
 */
export class XmlStream {
  constructor({ records, onRecord, onStructural }) {
    this.records = new Set(records);
    this.onRecord = onRecord;
    this.onStructural = onStructural || (() => {});
    this.buf = '';
    this.depth = 0;
    this.names = [];
    this.building = [];      // nodes currently open inside a record
    this.bytes = 0;
    this.recordsEmitted = 0;
    this.structural = 0;
    this.mismatches = 0;
  }

  write(chunk) {
    this.bytes += chunk.length;
    const s = this.buf.length ? this.buf + chunk : chunk;
    const n = s.length;
    let pos = 0;
    for (;;) {
      const lt = s.indexOf('<', pos);
      if (lt === -1) { this._text(s.slice(pos)); pos = n; break; }
      if (lt > pos) this._text(s.slice(pos, lt));
      const c1 = s.charCodeAt(lt + 1);
      if (c1 !== c1) { pos = lt; break; }                       // '<' is the last char; wait for more
      if (c1 === 33 /* ! */) {
        if (s.startsWith('<!--', lt)) {
          const e = s.indexOf('-->', lt + 4); if (e === -1) { pos = lt; break; }
          pos = e + 3; continue;
        }
        if (s.startsWith('<![CDATA[', lt)) {
          const e = s.indexOf(']]>', lt + 9); if (e === -1) { pos = lt; break; }
          this._rawText(s.slice(lt + 9, e)); pos = e + 3; continue;
        }
        const e = s.indexOf('>', lt + 2); if (e === -1) { pos = lt; break; }
        pos = e + 1; continue;
      }
      if (c1 === 63 /* ? */) {
        const e = s.indexOf('?>', lt + 2); if (e === -1) { pos = lt; break; }
        pos = e + 2; continue;
      }
      let gt = s.indexOf('>', lt + 1);
      if (gt === -1) { pos = lt; break; }
      let inner = s.slice(lt + 1, gt);
      if (inner.indexOf('"') !== -1) {
        // a '>' inside an attribute value would split the tag; keep reading until quotes balance
        while (!quotesBalanced(inner)) {
          gt = s.indexOf('>', gt + 1);
          if (gt === -1) break;
          inner = s.slice(lt + 1, gt);
        }
        if (gt === -1) { pos = lt; break; }
      }
      pos = gt + 1;
      this._tag(inner);
    }
    this.buf = pos < n ? s.slice(pos) : '';
  }

  end() {
    if (this.buf.trim().length && this.buf.indexOf('<') !== -1) {
      throw new Error('The response ended in the middle of a tag (it was cut off).');
    }
    if (this.names.length) {
      throw new Error(`The response ended before <${this.names[this.names.length - 1]}> was closed (it was cut off).`);
    }
  }

  _tag(inner) {
    if (inner.charCodeAt(0) === 47 /* / */) { this._close(inner.slice(1).trim()); return; }
    const selfClose = inner.charCodeAt(inner.length - 1) === 47;
    if (selfClose) inner = inner.slice(0, -1);
    let sp = -1;
    for (let i = 0; i < inner.length; i++) {
      const c = inner.charCodeAt(i);
      if (c === 32 || c === 9 || c === 10 || c === 13) { sp = i; break; }
    }
    const name = sp === -1 ? inner : inner.slice(0, sp);
    const attrs = sp === -1 ? null : parseAttrs(inner.slice(sp + 1));
    this._open(name, attrs);
    if (selfClose) this._close(name);
  }

  _open(name, attrs) {
    this.names.push(name);
    if (this.building.length || this.records.has(name)) {
      const node = new Node(name, attrs);
      if (this.building.length) this.building[this.building.length - 1].children.push(node);
      this.building.push(node);
    }
  }

  _close(name) {
    const top = this.names.pop();
    if (top !== name) this.mismatches++;
    if (!this.building.length) return;
    const node = this.building.pop();
    node.text = decodeEntities(node.text).trim();   // decode once, after all chunks of the text have arrived
    if (this.building.length) return;                           // still inside an outer record
    if (this.records.has(node.name)) {
      if (node.children.length === 0 && !node.attrs) { this.structural++; this.onStructural(node.name, node.text); }
      else { this.recordsEmitted++; this.onRecord(node); }
    }
  }

  _text(t) {
    if (!this.building.length || t.length === 0) return;
    const cur = this.building[this.building.length - 1];
    if (cur.children.length && !t.trim()) return;              // indentation between child tags
    cur.text += t;                                              // raw; decoded when the element closes
  }
  _rawText(t) {                                                 // CDATA: escape so the later decode restores it exactly
    if (this.building.length) this.building[this.building.length - 1].text += t.replace(/&/g, '&amp;');
  }
}

// Decode a byte stream into string chunks; detects UTF-16 (BOM) versus UTF-8.
export class ChunkDecoder {
  constructor() { this.dec = null; this.first = true; }
  decode(buf) {
    if (this.first) {
      this.first = false;
      const le = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
      const be = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff;
      this.dec = new TextDecoder(le ? 'utf-16le' : be ? 'utf-16be' : 'utf-8');
    }
    return this.dec.decode(buf, { stream: true });
  }
  flush() { return this.dec ? this.dec.decode() : ''; }
}

// Convenience for small documents (tests, small lists).
export function parseAll(xml, records) {
  const out = [];
  const s = new XmlStream({ records, onRecord: (n) => out.push(n) });
  s.write(xml); s.end();
  return out;
}

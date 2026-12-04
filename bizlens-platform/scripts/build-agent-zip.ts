// Builds dist/agent: the agent source plus a pinned node.exe, ready for the server to zip and hand out.
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const NODE_VERSION = 'v22.13.0';           // keep at or above the agent's engines floor
const root = process.cwd();
const cache = path.join(root, '.cache/node');
const out = path.join(root, 'dist/agent');
const archive = `node-${NODE_VERSION}-win-x64.zip`;
const base = `https://nodejs.org/dist/${NODE_VERSION}`;

async function get(url: string): Promise<Buffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not download ${url} (${r.status})`);
  return Buffer.from(await r.arrayBuffer());
}

fs.mkdirSync(cache, { recursive: true });
const zipPath = path.join(cache, archive);
if (!fs.existsSync(zipPath)) {
  console.log(`Downloading ${archive} ...`);
  const sums = (await get(`${base}/SHASUMS256.txt`)).toString();
  const want = sums.split('\n').find((l) => l.trim().endsWith(archive))?.split(/\s+/)[0];
  if (!want) throw new Error(`No checksum listed for ${archive}`);
  const data = await get(`${base}/${archive}`);
  const got = createHash('sha256').update(data).digest('hex');
  if (got !== want) throw new Error(`Checksum mismatch for ${archive}: expected ${want}, got ${got}`);
  fs.writeFileSync(zipPath, data);
}
const exe = path.join(cache, `node-${NODE_VERSION}.exe`);      // versioned, so bumping the pin never reuses an old build
if (!fs.existsSync(exe)) {
  // read node.exe straight out of the official zip: no external tar, same on every shell
  const zip = fs.readFileSync(zipPath);
  const want = `node-${NODE_VERSION}-win-x64/node.exe`;
  let eocd = zip.length - 22;
  while (eocd >= 0 && zip.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  let p = zip.readUInt32LE(eocd + 16), found = false;
  for (let i = zip.readUInt16LE(eocd + 10); i > 0; i--) {
    const method = zip.readUInt16LE(p + 10), csize = zip.readUInt32LE(p + 20), nlen = zip.readUInt16LE(p + 28), xlen = zip.readUInt16LE(p + 30), clen = zip.readUInt16LE(p + 32), lh = zip.readUInt32LE(p + 42);
    if (zip.subarray(p + 46, p + 46 + nlen).toString() === want) {
      const start = lh + 30 + zip.readUInt16LE(lh + 26) + zip.readUInt16LE(lh + 28);
      const raw = zip.subarray(start, start + csize);
      fs.writeFileSync(exe, method === 8 ? zlib.inflateRawSync(raw) : raw);
      found = true; break;
    }
    p += 46 + nlen + xlen + clen;
  }
  if (!found) throw new Error(`${want} not found in ${archive}`);
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'apps/agent/src'), path.join(out, 'src'), { recursive: true });
fs.copyFileSync(path.join(root, 'apps/agent/package.json'), path.join(out, 'package.json'));
fs.copyFileSync(path.join(root, 'apps/agent/BizLens Agent.cmd'), path.join(out, 'BizLens Agent.cmd'));
fs.copyFileSync(exe, path.join(out, 'node.exe'));
console.log(`Built ${out}`);

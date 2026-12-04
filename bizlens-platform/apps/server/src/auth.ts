import crypto from 'node:crypto';

const SECRET = (() => {
  const s = process.env.BIZLENS_SECRET;
  if (s && s.length >= 16) return s;
  if (process.env.NODE_ENV === 'production') throw new Error('BIZLENS_SECRET (16+ chars) is required in production');
  return 'dev-only-secret-change-me-' + 'x'.repeat(8);
})();

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, salt, hash] = stored.split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const calc = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), 64, { N: 16384, r: 8, p: 1 });
  const want = Buffer.from(hash, 'base64');
  return want.length === calc.length && crypto.timingSafeEqual(calc, want);
}

export interface TokenUser { uid: number; org: number; role: 'admin' | 'advisor' | 'client' }

export function signToken(u: TokenUser, ttlSeconds = 60 * 60 * 12): string {
  const body = b64(JSON.stringify({ ...u, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const sig = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}
export function verifyToken(t: string): TokenUser | null {
  const [body, sig] = t.split('.');
  if (!body || !sig) return null;
  const want = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (typeof p.exp !== 'number' || p.exp < Date.now() / 1000) return null;
    return { uid: p.uid, org: p.org, role: p.role };
  } catch { return null; }
}

export const newAgentToken = () => 'agt_' + crypto.randomBytes(24).toString('base64url');
/** Six characters with no 0/O/1/I, easy to read out and type. */
export const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newPairingCode = (): string => Array.from({ length: 6 }, () => PAIRING_ALPHABET[crypto.randomInt(PAIRING_ALPHABET.length)]).join('');
export const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

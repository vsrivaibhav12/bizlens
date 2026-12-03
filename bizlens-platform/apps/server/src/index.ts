import { buildApp } from './app.ts';
import { migrate, openDb } from './db.ts';

const db = await openDb();
await migrate(db);
const app = await buildApp(db);
const port = Number(process.env.PORT ?? 8080);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
console.log(`BizLens server on http://localhost:${port}  (database: ${db.kind})`);
const stop = async () => { await app.close(); await db.close(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);

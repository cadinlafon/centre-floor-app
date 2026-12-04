import { getDb } from '../lib/server.js';
import { runSchedulerTick } from '../lib/liveScheduler.js';

// Runs every minute on the deployed site (Netlify scheduled function).
export default async function handler() {
  const db = getDb();
  if (!db) return new Response('not configured', { status: 500 });
  const result = await runSchedulerTick(db);
  return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

export const config = { schedule: '* * * * *' };

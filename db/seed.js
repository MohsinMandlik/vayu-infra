// Idempotent synthetic seed runner (SIMULATION mode only)
const fs = require('fs');
const path = require('path');
const { getPool, closePool } = require('../lib/db');
const { logger } = require('../lib/logger');

async function runSeed() {
  const sql = fs.readFileSync(path.join(__dirname, 'seed.sql'), 'utf8');
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    const counts = await client.query(`
      SELECT
        (SELECT COUNT(*)::int FROM campaigns) AS campaigns,
        (SELECT COUNT(*)::int FROM leads) AS leads,
        (SELECT COUNT(*)::int FROM calls) AS calls,
        (SELECT COUNT(*)::int FROM call_events) AS call_events,
        (SELECT COUNT(*)::int FROM conversation_transcripts) AS transcripts,
        (SELECT COUNT(*)::int FROM prompt_versions) AS prompt_versions
    `);
    logger.info('seed_complete', { mode: 'SIMULATION', counts: counts.rows[0] });
    return counts.rows[0];
  } catch (err) {
    await client.query('ROLLBACK');
    logger.error('seed_failed', { error: err.message });
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  runSeed()
    .then(counts => console.log('Seed complete (SIMULATION data):', JSON.stringify(counts)))
    .catch(err => {
      console.error('Seed failed:', err.message);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}

module.exports = { runSeed };

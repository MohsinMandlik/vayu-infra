// Shared PostgreSQL connection pool (uses pg only)
const { Pool } = require('pg');
const { getConfig } = require('./config');
const { logger } = require('./logger');

let pool = null;

function getPool() {
  if (!pool) {
    const cfg = getConfig();
    pool = new Pool({
      connectionString: cfg.databaseUrl,
      max: 8,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2500
    });
    pool.on('error', (err) => {
      logger.error('pg_pool_error', { error: err.message });
    });
  }
  return pool;
}

async function checkDbHealth() {
  const start = Date.now();
  try {
    const p = getPool();
    const res = await p.query('SELECT NOW() AS server_time');
    return {
      connected: true,
      latencyMs: Date.now() - start,
      serverTime: res.rows[0].server_time
    };
  } catch (err) {
    return {
      connected: false,
      latencyMs: Date.now() - start,
      error: err.code || err.message
    };
  }
}

async function closePool() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = { getPool, checkDbHealth, closePool };

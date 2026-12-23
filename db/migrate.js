// Zero-dependency SQL migration runner (uses pg only)
const fs = require('fs');
const path = require('path');
const { getPool, closePool } = require('../lib/db');
const { logger } = require('../lib/logger');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

async function ensureMigrationsTable(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function runMigrations({ statusOnly = false } = {}) {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await ensureMigrationsTable(client);
    const { rows: appliedRows } = await client.query('SELECT filename, applied_at FROM schema_migrations ORDER BY filename ASC');
    const applied = new Set(appliedRows.map(r => r.filename));
    const files = fs.readdirSync(MIGRATIONS_DIR).filter(f => f.endsWith('.sql')).sort();

    if (statusOnly) {
      for (const file of files) {
        const state = applied.has(file) ? 'APPLIED' : 'PENDING';
        console.log(`[${state}] ${file}`);
      }
      return { applied: appliedRows.length, pending: files.filter(f => !applied.has(f)).length };
    }

    let appliedCount = 0;
    for (const file of files) {
      if (applied.has(file)) {
        logger.info('migration_skipped', { file });
        continue;
      }
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        await client.query('COMMIT');
        appliedCount++;
        logger.info('migration_applied', { file });
      } catch (err) {
        await client.query('ROLLBACK');
        logger.error('migration_failed', { file, error: err.message });
        throw err;
      }
    }
    return { appliedCount, totalFiles: files.length };
  } finally {
    client.release();
  }
}

if (require.main === module) {
  const statusOnly = process.argv.includes('--status');
  runMigrations({ statusOnly })
    .then(res => {
      console.log('Migration complete:', JSON.stringify(res));
    })
    .catch(err => {
      console.error('Migration failed:', err.message);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}

module.exports = { runMigrations };

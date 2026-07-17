import { getClient } from './src/config/database.js';

async function run() {
  const client = await getClient();
  try {
    const res = await client.query(`
      SELECT tablename FROM pg_catalog.pg_tables 
      WHERE schemaname != 'pg_catalog' AND schemaname != 'information_schema'
    `);
    const tables = res.rows.map(r => r.tablename).filter(t => t !== 'session');
    
    if (tables.length > 0) {
      await client.query(`TRUNCATE TABLE ${tables.join(', ')} CASCADE`);
      console.log('Truncated tables:', tables);
    }
  } catch (err) {
    console.error(err);
  } finally {
    client.release();
    process.exit(0);
  }
}
run();

/**
 * Database Configuration
 * Manages PostgreSQL connection pool using pg.
 */
import pkg from 'pg';
const { Pool } = pkg;
import { config } from './env.js';

const poolConfig = config.db.connectionString
  ? { connectionString: config.db.connectionString }
  : {
      user: config.db.user,
      host: config.db.host,
      database: config.db.database,
      password: config.db.password,
      port: config.db.port,
    };

// Most managed production DBs (Render, Heroku, AWS RDS) require SSL.
if (config.env === 'production' || (config.db.connectionString && (config.db.connectionString.includes('render.com') || config.db.connectionString.includes('sslmode=require')))) {
  poolConfig.ssl = { rejectUnauthorized: false };
}

const pool = new Pool(poolConfig);

pool.on('error', (err, client) => {
  // Do NOT terminate the Node process. Just log and allow the pool to recover.
  console.error('Unexpected error on idle client', err);
});

export const query = (text, params) => pool.query(text, params);
export const getClient = () => pool.connect();

export default pool;

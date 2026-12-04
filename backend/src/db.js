const { Pool } = require("pg");

const isProduction = process.env.NODE_ENV === "production";
const sslMode = (process.env.PGSSLMODE || "").toLowerCase();

const pool = new Pool({
  host: process.env.PGHOST,
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE,
  user: process.env.PGUSER,
  password: process.env.PGPASSWORD,

  // Neon 線上連線需要 SSL；本機 PostgreSQL 不需要
  ssl: isProduction || sslMode === "require"
    ? {
        rejectUnauthorized: false,
      }
    : false,
});

module.exports = pool;
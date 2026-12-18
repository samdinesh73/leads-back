import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';
import authRoutes from './routes/auth.js';
import agentRoutes from './routes/agents.js';
import leadRoutes from './routes/leads.js';
import { auth } from './lib/auth.js';
import { prisma } from './lib/prisma.js';

const app = express();
// const PORT = Number(process.env.PORT || 5000);
const PORT = process.env.PORT || 5000

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    exposedHeaders: ['set-auth-token'],
  })
);

const betterAuthHandler = toNodeHandler(auth);

// Mount Better Auth handler BEFORE express.json(), preserving /api/auth/login & /api/auth/me
app.use('/api/auth', (req, res, next) => {
  if (req.path === '/login' && req.method === 'POST') {
    return express.json({ limit: '1mb' })(req, res, () =>
      authRoutes(req, res, next)
    );
  }
  if (req.path === '/me' && req.method === 'GET') {
    return authRoutes(req, res, next);
  }
  return betterAuthHandler(req, res);
});

app.use(express.json({ limit: '5mb' }));

app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Leads CRM API',
    health: '/api/health',
  });
});

app.get('/api/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      service: 'Leads CRM API',
      database: 'connected',
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      service: 'Leads CRM API',
      database: 'disconnected',
      detail: err.message,
    });
  }
});

app.use('/api/agents', agentRoutes);
app.use('/api/leads', leadRoutes);

app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

async function ensureColumn(table, column, alterSql) {
  const existing = await prisma.$queryRaw`
    SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${column}
  `;
  if (Array.isArray(existing) && existing.length === 0) {
    await prisma.$executeRawUnsafe(alterSql);
    console.log(`Added missing ${table}.${column} column`);
  }
}

async function ensureSchemaColumns() {
  try {
    await ensureColumn(
      'users',
      'email_verified',
      'ALTER TABLE `users` ADD COLUMN `email_verified` TINYINT(1) NOT NULL DEFAULT 1 AFTER `email`'
    );
    await ensureColumn(
      'users',
      'image',
      'ALTER TABLE `users` ADD COLUMN `image` TEXT NULL AFTER `email_verified`'
    );
    await prisma.$executeRawUnsafe(
      'ALTER TABLE `users` MODIFY COLUMN `password_hash` VARCHAR(255) NULL'
    );
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`sessions\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`expires_at\` DATETIME(3) NOT NULL,
        \`token\` VARCHAR(255) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        \`ip_address\` VARCHAR(64) NULL,
        \`user_agent\` TEXT NULL,
        \`user_id\` INT NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`sessions_token_key\` (\`token\`),
        INDEX \`sessions_user_id_idx\` (\`user_id\`),
        CONSTRAINT \`sessions_user_id_fkey\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`accounts\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`account_id\` VARCHAR(191) NOT NULL,
        \`provider_id\` VARCHAR(80) NOT NULL,
        \`user_id\` INT NOT NULL,
        \`access_token\` TEXT NULL,
        \`refresh_token\` TEXT NULL,
        \`id_token\` TEXT NULL,
        \`access_token_expires_at\` DATETIME(3) NULL,
        \`refresh_token_expires_at\` DATETIME(3) NULL,
        \`scope\` TEXT NULL,
        \`password\` VARCHAR(255) NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        INDEX \`accounts_user_id_idx\` (\`user_id\`),
        CONSTRAINT \`accounts_user_id_fkey\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`verifications\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`identifier\` VARCHAR(191) NOT NULL,
        \`value\` TEXT NOT NULL,
        \`expires_at\` DATETIME(3) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        INDEX \`verifications_identifier_idx\` (\`identifier\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await prisma.$executeRawUnsafe(`
      INSERT INTO \`accounts\` (\`account_id\`, \`provider_id\`, \`user_id\`, \`password\`, \`created_at\`, \`updated_at\`)
      SELECT CAST(u.\`id\` AS CHAR), 'credential', u.\`id\`, u.\`password_hash\`, NOW(3), NOW(3)
      FROM \`users\` u
      WHERE u.\`password_hash\` IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM \`accounts\` a
          WHERE a.\`user_id\` = u.\`id\` AND a.\`provider_id\` = 'credential'
        )
    `);
    await ensureColumn(
      'leads',
      'email',
      'ALTER TABLE `leads` ADD COLUMN `email` VARCHAR(191) NULL AFTER `phone`'
    );
    await ensureColumn(
      'users',
      'email_verified',
      'ALTER TABLE `users` ADD COLUMN `email_verified` TINYINT(1) NOT NULL DEFAULT 1 AFTER `email`'
    );
    await ensureColumn(
      'users',
      'image',
      'ALTER TABLE `users` ADD COLUMN `image` TEXT NULL AFTER `email_verified`'
    );
    await prisma.$executeRawUnsafe(
      'ALTER TABLE `users` MODIFY COLUMN `password_hash` VARCHAR(255) NULL'
    );
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`sessions\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`expires_at\` DATETIME(3) NOT NULL,
        \`token\` VARCHAR(255) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        \`ip_address\` VARCHAR(64) NULL,
        \`user_agent\` TEXT NULL,
        \`user_id\` INT NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE INDEX \`sessions_token_key\` (\`token\`),
        INDEX \`sessions_user_id_idx\` (\`user_id\`),
        CONSTRAINT \`sessions_user_id_fkey\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`accounts\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`account_id\` VARCHAR(191) NOT NULL,
        \`provider_id\` VARCHAR(80) NOT NULL,
        \`user_id\` INT NOT NULL,
        \`access_token\` TEXT NULL,
        \`refresh_token\` TEXT NULL,
        \`id_token\` TEXT NULL,
        \`access_token_expires_at\` DATETIME(3) NULL,
        \`refresh_token_expires_at\` DATETIME(3) NULL,
        \`scope\` TEXT NULL,
        \`password\` VARCHAR(255) NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        INDEX \`accounts_user_id_idx\` (\`user_id\`),
        CONSTRAINT \`accounts_user_id_fkey\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`users\` (\`id\`)
          ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`verifications\` (
        \`id\` INT NOT NULL AUTO_INCREMENT,
        \`identifier\` VARCHAR(191) NOT NULL,
        \`value\` TEXT NOT NULL,
        \`expires_at\` DATETIME(3) NOT NULL,
        \`created_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        INDEX \`verifications_identifier_idx\` (\`identifier\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await prisma.$executeRawUnsafe(`
      INSERT INTO \`accounts\` (\`account_id\`, \`provider_id\`, \`user_id\`, \`password\`, \`created_at\`, \`updated_at\`)
      SELECT CAST(u.\`id\` AS CHAR), 'credential', u.\`id\`, u.\`password_hash\`, NOW(3), NOW(3)
      FROM \`users\` u
      WHERE u.\`password_hash\` IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM \`accounts\` a
          WHERE a.\`user_id\` = u.\`id\` AND a.\`provider_id\` = 'credential'
        )
    `);
    await ensureColumn(
      'leads',
      'extra_data',
      'ALTER TABLE `leads` ADD COLUMN `extra_data` JSON NULL AFTER `source`'
    );
    await ensureColumn(
      'call_logs',
      'call_type',
      "ALTER TABLE `call_logs` ADD COLUMN `call_type` VARCHAR(20) NOT NULL DEFAULT 'MANUAL' AFTER `status_after`"
    );
    await ensureColumn(
      'call_logs',
      'phone_number',
      'ALTER TABLE `call_logs` ADD COLUMN `phone_number` VARCHAR(40) NULL AFTER `call_type`'
    );
    await ensureColumn(
      'call_logs',
      'device_call_id',
      'ALTER TABLE `call_logs` ADD COLUMN `device_call_id` VARCHAR(80) NULL UNIQUE AFTER `phone_number`'
    );
    await ensureColumn(
      'call_logs',
      'recording_path',
      'ALTER TABLE `call_logs` ADD COLUMN `recording_path` VARCHAR(255) NULL AFTER `device_call_id`'
    );
    await ensureColumn(
      'call_logs',
      'recording_mime',
      'ALTER TABLE `call_logs` ADD COLUMN `recording_mime` VARCHAR(80) NULL AFTER `recording_path`'
    );
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS \`app_settings\` (
        \`setting_key\` VARCHAR(80) NOT NULL,
        \`setting_value\` TEXT NOT NULL,
        \`updated_at\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`setting_key\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  } catch (err) {
    console.warn('Schema column check skipped:', err.message);
  }
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Leads CRM Backend running on http://0.0.0.0:${PORT}`);
  if (!process.env.DATABASE_URL) {
    console.error('WARNING: DATABASE_URL environment variable is not set!');
  }
  if (!process.env.BETTER_AUTH_SECRET && !process.env.JWT_SECRET) {
    console.error('WARNING: BETTER_AUTH_SECRET environment variable is not set!');
  }
  ensureSchemaColumns();
});

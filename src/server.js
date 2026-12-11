require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Command } = require('commander');
const express = require('express');
const pgp = require('pg-promise')();

const program = new Command();
program
  .requiredOption('--host <host>', 'server host')
  .requiredOption('--port <port>', 'server port')
  .requiredOption('--photos-dir <dir>', 'directory for photo files');

program.parse(process.argv);
const opts = program.opts();

const port = Number(opts.port);
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  console.error('Error: --port must be a valid integer between 1 and 65535');
  process.exit(1);
}

const photosDir = path.resolve(opts.photosDir);
fs.mkdirSync(photosDir, { recursive: true });

const db = pgp({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.get('/health', async (req, res, next) => {
  try {
    await db.one('SELECT 1 AS ok');
    res.json({ status: 'ok' });
  } catch (err) {
    next(err);
  }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
  });
});

app.listen(port, opts.host, () => {
  console.log(`Server listening on http://${opts.host}:${port}, photosDir=${photosDir}`);
});
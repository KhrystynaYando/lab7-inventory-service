
const pgp = require('pg-promise')();

// Завантажуємо змінні з файлу .env
require('dotenv').config();

// Налаштування підключення до PostgreSQL
const db = pgp({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

// Експортуємо підключення, щоб використовувати його в інших файлах
module.exports = db;

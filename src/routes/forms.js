
const express = require('express');
const path = require('path');

// Імпортуємо допоміжну функцію для формування помилок
const { sendError } = require('../utils/helpers');

const router = express.Router();

// Відображення форми реєстрації речі
router.get('/register', (req, res) => {
  res.sendFile(
    path.join(__dirname, '..', '..', 'public', 'register.html')
  );
});

// Обробка непідтримуваних методів для реєстрації
router.all('/register', (req, res) => {
  return sendError(
    res,
    405,
    'METHOD_NOT_ALLOWED',
    'Метод не підтримується для цього шляху',
    { Allow: 'GET' }
  );
});

// Відображення форми пошуку речі
router.get('/search', (req, res) => {
  res.sendFile(
    path.join(__dirname, '..', '..', 'public', 'search.html')
  );
});

// Обробка непідтримуваних методів для пошуку
router.all('/search', (req, res) => {
  return sendError(
    res,
    405,
    'METHOD_NOT_ALLOWED',
    'Метод не підтримується для цього шляху',
    { Allow: 'GET' }
  );
});

// Експортуємо маршрутизатор
module.exports = router;

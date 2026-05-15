const { app, dbInit, pool } = require('./app');

const PORT = process.env.PORT || 3000;

async function start() {
  await dbInit;

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Сервер запущен на http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Ошибка запуска сервера:', err);
  process.exit(1);
});

process.on('SIGINT', async () => {
  console.log('Завершение работы сервера...');
  await pool.end();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('Завершение работы сервера...');
  await pool.end();
  process.exit(0);
});

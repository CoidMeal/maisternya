# maisternya

Сайт для заявки на мастер-класс с админ-панелью, магазином и блогом. Данные хранятся в PostgreSQL, а медиа-файлы — в папке `public/uploads`.

## Деплой на Vercel

- Разместите проект в репозитории GitHub.
- В Vercel настройте переменные окружения:
  - `DATABASE_URL` — URL вашей PostgreSQL базы в Supabase.
  - `SUPABASE_URL` — адрес Supabase проекта, например `https://...supabase.co`.
  - `SUPABASE_SERVICE_ROLE_KEY` — secret key для загрузки файлов в Supabase Storage.
  - `SUPABASE_BUCKET` — имя bucket, по умолчанию `uploads`.
- В корне проекта уже есть `vercel.json` — он перенаправляет статические файлы из `public` и API-запросы в функцию.
- После деплоя сайт будет доступен на вашем Vercel-домене.

> Важно: для Vercel загрузка файлов в админке сохраняется в Supabase Storage, а не на сервере Vercel. Для этого нужно создать bucket `uploads` в Supabase Storage.

## Push кода в репозиторий

1. Подготовьте файлы к коммиту:
   ```bash
   git add .
   ```
2. Создайте коммит:
   ```bash
   git commit -m "Deploy site to Vercel"
   ```
3. Отправьте изменения на GitHub:
   ```bash
   git push origin main
   ```

## Запуск

1. Установите зависимости:
   ```bash
   npm install
   ```

2. Установите и настройте PostgreSQL или используйте Supabase. Если вы используете Supabase, экспортируйте URL в переменную окружения:
   ```bash
   export DATABASE_URL="postgresql://postgres.rjjxqyetbupjngrnphbe:frG228317(tu@aws-0-eu-west-3.pooler.supabase.com:6543/postgres"
   ```

   Если используете локальный PostgreSQL, выполните:
   ```bash
   sudo apt update && sudo apt install -y postgresql postgresql-contrib
   sudo service postgresql start
   psql -U postgres -c "CREATE DATABASE maisternya;"
   psql -U postgres -c "ALTER USER postgres PASSWORD 'password';"
   ```

3. Запустите сервер:
   ```bash
   npm start
   ```

4. Откройте в браузере:
   ```
   http://localhost:3000
   ```

## Страницы

- Главная: `/` — форма заявки на мастер-класс.
- Админ: `/admin.html` — управление заявками, товарами и статьями.

## API

- `POST /api/apply` — отправить заявку.
- `GET /api/applications` — получить все заявки.
- `PUT /api/applications/:id/note` — сохранить заметку к заявке.
- `DELETE /api/applications/:id` — удалить заявку.
- `GET /api/products` — получить товары для магазина.
- `GET /api/articles` — получить статьи блога.
- `POST /api/products` — добавить товар.
- `PUT /api/products/:id` — изменить видимость товара.
- `DELETE /api/products/:id` — удалить товар.
- `POST /api/articles` — добавить статью.
- `DELETE /api/articles/:id` — удалить статью.

## База данных

- Приложение теперь использует PostgreSQL.
- Для локального запуска база создаётся и инициализируется автоматически.
- Загруженные изображения сохраняются в `public/uploads`, но на Vercel эта папка не является постоянным хранилищем.

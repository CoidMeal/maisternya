const path = require('path');
const fs = require('fs');
const os = require('os');
const express = require('express');
const { Pool } = require('pg');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const dataDir = path.join(__dirname, 'data');
const defaultUploadsDir = path.join(__dirname, 'public', 'uploads');
const isVercel = Boolean(process.env.VERCEL);
const uploadsDir = isVercel ? path.join(os.tmpdir(), 'uploads') : defaultUploadsDir;
const ADMIN_PASSWORD = 'aNaStAs!s666';

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_ROLE ||
  process.env.SUPABASE_SERVICE_KEY;
const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'uploads';
const databaseUrl =
  process.env.DATABASE_URL ||
  process.env.SUPABASE_DB_URL ||
  process.env.PG_CONNECTION_STRING ||
  process.env.PG_URI;
const useSupabaseStorage = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

if (isVercel && !useSupabaseStorage) {
  console.warn('Запущено на Vercel без Supabase storage: файлы будут сохраняться во временной папке /tmp и не сохранятся надолго.');
}

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const upload = multer({
  storage: (useSupabaseStorage || isVercel) ? multer.memoryStorage() : multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadsDir),
    filename: (req, file, cb) => {
      const safeName = file.originalname.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '');
      cb(null, `${Date.now()}-${safeName}`);
    }
  }),
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    cb(null, allowed.includes(file.mimetype));
  },
  limits: { fileSize: 5 * 1024 * 1024 }
});

const supabase = useSupabaseStorage ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) : null;

const poolOptions = {
  ssl: { rejectUnauthorized: false }
};

if (databaseUrl) {
  poolOptions.connectionString = databaseUrl;
}

const pool = new Pool(poolOptions);

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('Supabase storage credentials не полностью заданы: SUPABASE_URL или SUPABASE_SERVICE_ROLE_KEY отсутствует. Загрузка файлов в Supabase не будет работать.');
}

if (!databaseUrl) {
  console.warn('DATABASE_URL не установлен. Pool будет использовать стандартные переменные PG_* при их наличии.');
}

function makeSafeFileName(filename) {
  return filename.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '');
}

async function getStoredImagePath(file, imageUrl) {
  if (imageUrl && imageUrl.trim()) {
    return imageUrl.trim();
  }
  if (!file) {
    return null;
  }

  if (useSupabaseStorage) {
    const fileName = `${Date.now()}-${makeSafeFileName(file.originalname)}`;
    const filePath = fileName;
    const { data, error } = await supabase.storage.from(SUPABASE_BUCKET).upload(filePath, file.buffer, {
      contentType: file.mimetype,
      cacheControl: '3600',
      upsert: false
    });

    if (error) {
      throw error;
    }

    const { data: urlData, error: urlError } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(filePath);
    if (urlError) {
      throw urlError;
    }
    return urlData.publicUrl;
  }

  if (file.path) {
    return `/uploads/${path.basename(file.path)}`;
  }

  const fileName = `${Date.now()}-${makeSafeFileName(file.originalname)}`;
  const destPath = path.join(uploadsDir, fileName);
  fs.writeFileSync(destPath, file.buffer);
  return `/uploads/${fileName}`;
}


pool.on('connect', () => {
  console.log('PostgreSQL база данных подключена');
});

pool.on('error', (err) => {
  console.error('Ошибка подключения к PostgreSQL:', err);
  process.exit(1);
});

async function initializeDatabase() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS applications (
        id SERIAL PRIMARY KEY,
        name TEXT DEFAULT '',
        contact_type TEXT NOT NULL,
        contact_value TEXT NOT NULL,
        people_count INTEGER NOT NULL,
        date TEXT NOT NULL,
        request_type TEXT NOT NULL,
        product_id INTEGER,
        message TEXT,
        note TEXT,
        submitted_at TIMESTAMP NOT NULL
      )
    `);

    const columnsResult = await pool.query(`
      SELECT column_name FROM information_schema.columns 
      WHERE table_name = 'applications' AND table_schema = 'public'
    `);
    const existing = columnsResult.rows.map(row => row.column_name);
    const hasLegacyColumns = existing.includes('email') || existing.includes('phone') || existing.includes('course');

    if (hasLegacyColumns) {
      console.log('Найдена старая схема таблицы applications, выполняется миграция...');
      await pool.query(`
        CREATE TABLE IF NOT EXISTS applications_new (
          id SERIAL PRIMARY KEY,
          name TEXT DEFAULT '',
          contact_type TEXT NOT NULL,
          contact_value TEXT NOT NULL,
          people_count INTEGER NOT NULL,
          date TEXT NOT NULL,
          request_type TEXT NOT NULL,
          product_id INTEGER,
          message TEXT,
          note TEXT,
          submitted_at TIMESTAMP NOT NULL
        )
      `);

      const nameExpr = existing.includes('name') ? 'name' : "''";
      const contactValueExpr = existing.includes('phone') ? 'phone' : "''";
      const dateExpr = existing.includes('course') ? 'course' : "''";
      const messageExpr = existing.includes('message') ? 'message' : "''";
      const noteExpr = existing.includes('note') ? 'note' : "''";
      const submittedAtExpr = existing.includes('submitted_at') ? 'submitted_at' : 'NOW()';

      await pool.query(`
        INSERT INTO applications_new (name, contact_type, contact_value, people_count, date, request_type, product_id, message, note, submitted_at)
        SELECT ${nameExpr}, 'phone', ${contactValueExpr}, 1, ${dateExpr}, 'masterclass', NULL, ${messageExpr}, ${noteExpr}, ${submittedAtExpr}
        FROM applications
      `);

      await pool.query('DROP TABLE applications');
      await pool.query('ALTER TABLE applications_new RENAME TO applications');
      console.log('Миграция таблицы applications успешно выполнена.');
    }

    const addColumn = async (name, type) => {
      if (!existing.includes(name)) {
        await pool.query(`ALTER TABLE applications ADD COLUMN IF NOT EXISTS ${name} ${type}`);
      }
    };

    await addColumn('name', 'TEXT DEFAULT \'\'');
    await addColumn('contact_type', 'TEXT');
    await addColumn('contact_value', 'TEXT');
    await addColumn('people_count', 'INTEGER');
    await addColumn('date', 'TEXT');
    await addColumn('request_type', 'TEXT');
    await addColumn('product_id', 'INTEGER');
    await addColumn('message', 'TEXT');
    await addColumn('note', 'TEXT');

    await pool.query(`
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        price TEXT,
        image_path TEXT,
        visible BOOLEAN DEFAULT true,
        created_at TIMESTAMP NOT NULL
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS articles (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        content TEXT,
        image_path TEXT,
        published_at TIMESTAMP NOT NULL
      )
    `);

    console.log('База данных инициализирована');
  } catch (err) {
    console.error('Ошибка инициализации базы данных:', err);
    process.exit(1);
  }
}

const dbInit = initializeDatabase();

app.use(cookieParser('master-class-secret-key'));
app.use('/uploads', express.static(uploadsDir));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const checkAdminAuth = (req, res, next) => {
  if (req.signedCookies && req.signedCookies.adminAuth === '1') {
    return next();
  }
  res.status(401).json({ success: false, error: 'Не авторизованы в админ-панели.' });
};

app.post('/api/apply', async (req, res) => {
  const { name, contactType, contactValue, peopleCount, date, requestType, productId, message } = req.body;

  if (!contactType || !contactValue || !peopleCount || !date || !requestType) {
    return res.status(400).json({ success: false, error: 'Пожалуйста, заполните все обязательные поля.' });
  }

  const allowedContacts = ['instagram', 'telegram', 'phone'];
  if (!allowedContacts.includes(contactType)) {
    return res.status(400).json({ success: false, error: 'Неверный тип контакта.' });
  }

  const allowedRequests = ['masterclass', 'product'];
  if (!allowedRequests.includes(requestType)) {
    return res.status(400).json({ success: false, error: 'Неверный тип заявки.' });
  }

  if (requestType === 'product' && !productId) {
    return res.status(400).json({ success: false, error: 'Укажите товар, который хотите заказать.' });
  }

  if (requestType === 'masterclass' && contactType === 'phone' && !contactValue.trim()) {
    return res.status(400).json({ success: false, error: 'Укажите номер телефона.' });
  }

  try {
    const result = await pool.query(
      'INSERT INTO applications (name, contact_type, contact_value, people_count, date, request_type, product_id, message, submitted_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) RETURNING id',
      [name || '', contactType, contactValue, peopleCount, date, requestType, productId || null, message || '']
    );
    res.json({ success: true, applicationId: result.rows[0].id });
  } catch (err) {
    console.error('Ошибка сохранения заявки:', err);
    return res.status(500).json({ success: false, error: 'Не удалось сохранить заявку. Попробуйте позже.' });
  }
});

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body;
  if (password === ADMIN_PASSWORD) {
    res.cookie('adminAuth', '1', {
      signed: true,
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 86400000
    });
    res.json({ success: true });
  } else {
    res.status(401).json({ success: false, error: 'Неверный пароль.' });
  }
});

app.post('/api/admin/logout', (req, res) => {
  res.clearCookie('adminAuth');
  res.json({ success: true });
});

app.get('/api/applications', checkAdminAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        a.id,
        a.contact_type,
        a.contact_value,
        a.people_count,
        a.date,
        a.request_type,
        a.product_id,
        a.message,
        a.note,
        a.submitted_at,
        p.title AS product_title
      FROM applications a
      LEFT JOIN products p ON a.product_id = p.id
      ORDER BY a.id DESC
    `);
    res.json({ success: true, applications: result.rows || [] });
  } catch (err) {
    console.error('Error fetching applications:', err);
    return res.status(500).json({ success: false, error: 'Ошибка чтения заявок.' });
  }
});

app.put('/api/applications/:id/note', checkAdminAuth, async (req, res) => {
  const { id } = req.params;
  const { note } = req.body;
  try {
    await pool.query('UPDATE applications SET note = $1 WHERE id = $2', [note || '', id]);
    res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Не удалось сохранить заметку.' });
  }
});

app.delete('/api/applications/:id', checkAdminAuth, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM applications WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Не удалось удалить заявку.' });
  }
});

app.get('/api/products', async (req, res) => {
  try {
    const result = await pool.query('SELECT id, title, description, price, image_path FROM products WHERE visible = true ORDER BY id DESC');
    res.json({ success: true, products: result.rows });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Ошибка чтения продуктов.' });
  }
});

app.get('/api/articles', async (req, res) => {
  try {
    const result = await pool.query('SELECT id, title, published_at FROM articles ORDER BY id DESC');
    res.json({ success: true, articles: result.rows || [] });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Ошибка чтения статей.' });
  }
});

app.get('/api/articles/:id', async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query('SELECT id, title, content, image_path, published_at FROM articles WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Статья не найдена.' });
    }
    res.json({ success: true, article: result.rows[0] });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Ошибка чтения статьи.' });
  }
});

app.get('/api/admin/products', checkAdminAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT id, title, description, price, image_path, visible, created_at FROM products ORDER BY id DESC');
    res.json({ success: true, products: result.rows || [] });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Ошибка чтения продуктов.' });
  }
});

app.get('/api/admin/articles', checkAdminAuth, async (req, res) => {
  try {
    const result = await pool.query('SELECT id, title, content, image_path, published_at FROM articles ORDER BY id DESC');
    res.json({ success: true, articles: result.rows || [] });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Ошибка чтения статей.' });
  }
});

app.post('/api/products', checkAdminAuth, upload.single('image'), async (req, res) => {
  const { title, description, price, visible, imageUrl } = req.body;
  if (!title) {
    return res.status(400).json({ success: false, error: 'Укажите название продукта.' });
  }

  try {
    const imagePath = await getStoredImagePath(req.file, imageUrl);
    const result = await pool.query(
      'INSERT INTO products (title, description, price, image_path, visible, created_at) VALUES ($1, $2, $3, $4, $5, NOW()) RETURNING id',
      [title, description || '', price || '', imagePath, visible === 'on']
    );
    res.json({ success: true, productId: result.rows[0].id });
  } catch (err) {
    console.error('Ошибка сохранения продукта:', err);
    return res.status(500).json({ success: false, error: 'Не удалось сохранить продукт.' });
  }
});

app.put('/api/products/:id', checkAdminAuth, async (req, res) => {
  const { id } = req.params;
  const { visible } = req.body;
  try {
    await pool.query('UPDATE products SET visible = $1 WHERE id = $2', [visible === 'on', id]);
    res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Не удалось изменить видимость продукта.' });
  }
});

app.delete('/api/products/:id', checkAdminAuth, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM products WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Не удалось удалить продукт.' });
  }
});

app.post('/api/articles', checkAdminAuth, upload.single('image'), async (req, res) => {
  const { title, content, imageUrl } = req.body;
  if (!title) {
    return res.status(400).json({ success: false, error: 'Укажите заголовок статьи.' });
  }

  try {
    const imagePath = await getStoredImagePath(req.file, imageUrl);
    const result = await pool.query(
      'INSERT INTO articles (title, content, image_path, published_at) VALUES ($1, $2, $3, NOW()) RETURNING id',
      [title, content || '', imagePath]
    );
    res.json({ success: true, articleId: result.rows[0].id });
  } catch (err) {
    console.error('Ошибка сохранения статьи:', err);
    return res.status(500).json({ success: false, error: 'Не удалось сохранить статью.' });
  }
});

app.delete('/api/articles/:id', checkAdminAuth, async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM articles WHERE id = $1', [id]);
    res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Не удалось удалить статью.' });
  }
});

module.exports = { app, dbInit, pool };
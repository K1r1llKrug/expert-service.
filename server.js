const express = require('express');
const session = require('express-session');
const path = require('path');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const fs = require('fs');
const { Pool } = require('pg');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// ============================================
// ПОДКЛЮЧЕНИЕ К POSTGRESQL (ПРЯМО ЗДЕСЬ, БЕЗ ОТДЕЛЬНОГО ФАЙЛА)
// ============================================
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

// Функции для работы с БД
async function query(sql, params = []) {
    const result = await pool.query(sql, params);
    return result.rows;
}

async function get(sql, params = []) {
    const rows = await query(sql, params);
    return rows[0] || null;
}

async function run(sql, params = []) {
    const result = await pool.query(sql, params);
    return { lastID: result.rows[0]?.id || result.rowCount };
}

// ============================================
// НАСТРОЙКА ЗАГРУЗКИ ФАЙЛОВ
// ============================================
const uploadDir = path.join(__dirname, 'public/uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'public/uploads/');
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, 'avatar-' + uniqueSuffix + ext);
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif|webp/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        if (mimetype && extname) {
            return cb(null, true);
        }
        cb(new Error('Только изображения'));
    }
});

// ============================================
// MIDDLEWARE
// ============================================
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
    secret: process.env.SESSION_SECRET || 'expert-service-secret',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

function isAuthenticated(req, res, next) {
    if (req.session.userId) return next();
    res.status(401).json({ error: 'Не авторизован' });
}

function isAdmin(req, res, next) {
    if (req.session.userId && req.session.role === 'admin') return next();
    res.status(403).json({ error: 'Доступ запрещён' });
}

function isMaster(req, res, next) {
    if (req.session.userId && (req.session.role === 'master' || req.session.role === 'admin')) return next();
    res.status(403).json({ error: 'Доступ запрещён' });
}

// ============================================
// ИНИЦИАЛИЗАЦИЯ БАЗЫ ДАННЫХ (ТОЛЬКО ОДИН РАЗ!)
// ============================================
async function initDb() {
    console.log('🔄 Инициализация PostgreSQL...');
    
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                email VARCHAR(100) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role VARCHAR(20) DEFAULT 'user',
                avatar VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        await pool.query(`
            CREATE TABLE IF NOT EXISTS services (
                id SERIAL PRIMARY KEY,
                name VARCHAR(100) NOT NULL,
                description TEXT,
                price DECIMAL(10,2) DEFAULT 0,
                image VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        await pool.query(`
            CREATE TABLE IF NOT EXISTS requests (
                id SERIAL PRIMARY KEY,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                name VARCHAR(100) NOT NULL,
                phone VARCHAR(20) NOT NULL,
                service VARCHAR(100) NOT NULL,
                description TEXT,
                address VARCHAR(255),
                preferred_date VARCHAR(50),
                status VARCHAR(20) DEFAULT 'new',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        await pool.query(`
            CREATE TABLE IF NOT EXISTS reviews (
                id SERIAL PRIMARY KEY,
                user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                user_name VARCHAR(100) NOT NULL,
                rating INTEGER DEFAULT 5,
                comment TEXT NOT NULL,
                master_response TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        await pool.query(`
            CREATE TABLE IF NOT EXISTS news (
                id SERIAL PRIMARY KEY,
                title VARCHAR(200) NOT NULL,
                content TEXT NOT NULL,
                image VARCHAR(255),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        await pool.query(`
            CREATE TABLE IF NOT EXISTS vacancies (
                id SERIAL PRIMARY KEY,
                title VARCHAR(100) NOT NULL,
                description TEXT NOT NULL,
                requirements TEXT,
                salary VARCHAR(100),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        await pool.query(`
            CREATE TABLE IF NOT EXISTS photos (
                id SERIAL PRIMARY KEY,
                title VARCHAR(200),
                image VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        
        // Добавляем пользователей по умолчанию
        const hashedAdmin = await bcrypt.hash('admin123', 10);
        await pool.query(`
            INSERT INTO users (id, name, email, password, role, avatar) 
            VALUES (1, 'Администратор', 'admin@example.com', $1, 'admin', '/uploads/default-avatar.png')
            ON CONFLICT (id) DO NOTHING
        `, [hashedAdmin]);
        
        const hashedMaster = await bcrypt.hash('master123', 10);
        await pool.query(`
            INSERT INTO users (id, name, email, password, role, avatar) 
            VALUES (2, 'Иван Мастеров', 'master@example.com', $1, 'master', '/uploads/default-avatar.png')
            ON CONFLICT (id) DO NOTHING
        `, [hashedMaster]);
        
        const hashedUser = await bcrypt.hash('user123', 10);
        await pool.query(`
            INSERT INTO users (id, name, email, password, role, avatar) 
            VALUES (3, 'Тестовый Пользователь', 'user@example.com', $1, 'user', '/uploads/default-avatar.png')
            ON CONFLICT (id) DO NOTHING
        `, [hashedUser]);
        
        console.log('✅ PostgreSQL база данных готова!');
    } catch (err) {
        console.error('❌ Ошибка инициализации БД:', err);
    }
}

// ============================================
// AI ПОМОЩНИК (FALLBACK - РАБОТАЕТ ВСЕГДА)
// ============================================
function getFallbackResponse(message) {
    const m = message.toLowerCase();
    
    if (m.match(/привет|здравствуй|добрый день|hi|hello/i)) {
        return '👋 Здравствуйте! Я AI помощник сервисного центра "Эксперт Сервис". Чем могу помочь? 😊';
    }
    
    if (m.includes('цен') || m.includes('стоит') || m.includes('сколько')) {
        if (m.includes('холодильник')) return '💰 Ремонт холодильников от 1500₽. Бесплатная диагностика!';
        if (m.includes('стиральн')) return '💰 Ремонт стиральных машин от 1800₽. Бесплатная диагностика!';
        if (m.includes('телевизор')) return '💰 Ремонт телевизоров от 1200₽. Выезд мастера бесплатно!';
        return '💰 Позвоните для точной цены: +7 (3532) 61-11-38';
    }
    
    if (m.includes('телефон') || m.includes('позвонить')) {
        return '📞 Наши телефоны: +7 (3532) 61-11-38, +7 (3532) 22-06-66';
    }
    
    if (m.includes('адрес')) {
        return '📍 г. Оренбург, ул. Терешкова, 134а. Выезжаем по всему городу!';
    }
    
    if (m.includes('работ') || m.includes('график')) {
        return '🕒 ПН-ПТ 10:00-19:00, СБ 10:00-15:00, ВС выходной';
    }
    
    return '🤔 Задайте вопрос про ремонт техники, цены или контакты, и я помогу! 😊';
}

app.post('/api/chat', (req, res) => {
    const { message } = req.body;
    if (!message) return res.status(400).json({ error: 'Сообщение не может быть пустым' });
    res.json({ response: getFallbackResponse(message) });
});

// ============================================
// AUTH ROUTES
// ============================================
app.post('/api/register', async (req, res) => {
    const { name, email, password, role = 'user' } = req.body;
    if (!name || !email || !password) return res.status(400).json({ error: 'Все поля обязательны' });
    
    try {
        const existing = await get('SELECT id FROM users WHERE email = $1', [email]);
        if (existing) return res.status(400).json({ error: 'Email уже существует' });
        
        const hashedPassword = await bcrypt.hash(password, 10);
        const result = await pool.query(
            'INSERT INTO users (name, email, password, role, avatar) VALUES ($1, $2, $3, $4, $5) RETURNING id',
            [name, email, hashedPassword, role, null]
        );
        res.json({ id: result.rows[0].id, message: 'Регистрация успешна' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    
    try {
        const user = await get('SELECT * FROM users WHERE email = $1', [email]);
        if (!user) return res.status(401).json({ error: 'Неверный email или пароль' });
        
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) return res.status(401).json({ error: 'Неверный email или пароль' });
        
        req.session.userId = user.id;
        req.session.role = user.role;
        req.session.userName = user.name;
        
        res.json({ role: user.role, name: user.name, avatar: user.avatar || '/uploads/default-avatar.png' });
    } catch (err) {
        res.status(500).json({ error: 'Ошибка сервера' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ message: 'Выход выполнен' });
});

app.get('/api/me', async (req, res) => {
    if (!req.session.userId) return res.status(401).json({ error: 'Не авторизован' });
    
    try {
        const user = await get('SELECT id, name, email, role, avatar FROM users WHERE id = $1', [req.session.userId]);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
        res.json({ ...user, avatar: user.avatar || '/uploads/default-avatar.png' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/profile', isAuthenticated, upload.single('avatar'), async (req, res) => {
    const { name, currentPassword, newPassword } = req.body;
    const userId = req.session.userId;
    
    try {
        const user = await get('SELECT * FROM users WHERE id = $1', [userId]);
        if (!user) return res.status(404).json({ error: 'Пользователь не найден' });
        
        let updateFields = [];
        let updateValues = [];
        
        if (name && name !== user.name) {
            updateFields.push('name = $1');
            updateValues.push(name);
            req.session.userName = name;
        }
        
        if (currentPassword && newPassword) {
            const valid = await bcrypt.compare(currentPassword, user.password);
            if (!valid) return res.status(400).json({ error: 'Текущий пароль неверен' });
            const hashedPassword = await bcrypt.hash(newPassword, 10);
            updateFields.push('password = $' + (updateValues.length + 1));
            updateValues.push(hashedPassword);
        }
        
        if (req.file) {
            updateFields.push('avatar = $' + (updateValues.length + 1));
            updateValues.push('/uploads/' + req.file.filename);
        }
        
        if (updateFields.length > 0) {
            updateValues.push(userId);
            await pool.query(
                `UPDATE users SET ${updateFields.join(', ')} WHERE id = $${updateValues.length}`,
                updateValues
            );
        }
        
        const updatedUser = await get('SELECT id, name, email, role, avatar FROM users WHERE id = $1', [userId]);
        res.json({ ...updatedUser, avatar: updatedUser.avatar || '/uploads/default-avatar.png' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================
// REQUESTS
// ============================================
app.post('/api/requests', isAuthenticated, async (req, res) => {
    const { name, phone, service, description, address, date } = req.body;
    const userId = req.session.userId;
    
    if (!name || !phone || !service) return res.status(400).json({ error: 'Заполните обязательные поля' });
    
    try {
        const result = await pool.query(
            `INSERT INTO requests (user_id, name, phone, service, description, address, preferred_date, status) 
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
            [userId, name, phone, service, description || '', address || '', date || '', 'new']
        );
        res.json({ id: result.rows[0].id, message: 'Заявка успешно отправлена!' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/requests', isAuthenticated, async (req, res) => {
    const userId = req.session.userId;
    const role = req.session.role;
    
    let sql = `
        SELECT r.*, u.name as user_name 
        FROM requests r
        LEFT JOIN users u ON r.user_id = u.id
    `;
    let params = [];
    
    if (role === 'user') {
        sql += ' WHERE r.user_id = $1';
        params.push(userId);
    }
    
    sql += ' ORDER BY r.created_at DESC';
    
    try {
        const rows = await query(sql, params);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/requests/:id/status', isMaster, async (req, res) => {
    const { status } = req.body;
    const requestId = req.params.id;
    
    const validStatuses = ['new', 'in_progress', 'completed', 'cancelled'];
    if (!validStatuses.includes(status)) return res.status(400).json({ error: 'Неверный статус' });
    
    try {
        await pool.query('UPDATE requests SET status = $1 WHERE id = $2', [status, requestId]);
        res.json({ message: 'Статус обновлён' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================
// REVIEWS
// ============================================
app.get('/api/reviews', async (req, res) => {
    try {
        const rows = await query('SELECT * FROM reviews ORDER BY created_at DESC');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/reviews', isAuthenticated, async (req, res) => {
    const { rating, comment } = req.body;
    const userId = req.session.userId;
    const userName = req.session.userName;
    
    if (!comment) return res.status(400).json({ error: 'Напишите отзыв' });
    
    try {
        const result = await pool.query(
            'INSERT INTO reviews (user_id, user_name, rating, comment) VALUES ($1, $2, $3, $4) RETURNING id',
            [userId, userName, rating || 5, comment]
        );
        res.json({ id: result.rows[0].id, message: 'Спасибо за отзыв!' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/reviews/:id/response', isMaster, async (req, res) => {
    const { response } = req.body;
    const reviewId = req.params.id;
    
    try {
        await pool.query('UPDATE reviews SET master_response = $1 WHERE id = $2', [response, reviewId]);
        res.json({ message: 'Ответ добавлен' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================
// SERVICES, NEWS, VACANCIES, PHOTOS
// ============================================
app.get('/api/services', async (req, res) => {
    try {
        const rows = await query('SELECT * FROM services ORDER BY id');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/news', async (req, res) => {
    try {
        const rows = await query('SELECT * FROM news ORDER BY created_at DESC');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/vacancies', async (req, res) => {
    try {
        const rows = await query('SELECT * FROM vacancies ORDER BY created_at DESC');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/photos', async (req, res) => {
    try {
        const rows = await query('SELECT * FROM photos ORDER BY created_at DESC');
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================
// ADMIN ROUTES
// ============================================
app.get('/api/admin/users', isAdmin, async (req, res) => {
    try {
        const rows = await query('SELECT id, name, email, role, avatar, created_at FROM users');
        res.json(rows.map(user => ({ ...user, avatar: user.avatar || '/uploads/default-avatar.png' })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/users/:id/role', isAdmin, async (req, res) => {
    const { role } = req.body;
    const userId = req.params.id;
    
    if (!['admin', 'master', 'user'].includes(role)) return res.status(400).json({ error: 'Неверная роль' });
    
    try {
        await pool.query('UPDATE users SET role = $1 WHERE id = $2', [role, userId]);
        res.json({ message: 'Роль обновлена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/users/:id', isAdmin, async (req, res) => {
    const userId = req.params.id;
    if (userId == req.session.userId) return res.status(400).json({ error: 'Нельзя удалить самого себя' });
    
    try {
        await pool.query('DELETE FROM users WHERE id = $1', [userId]);
        res.json({ message: 'Пользователь удалён' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/services', isAdmin, upload.single('image'), async (req, res) => {
    const { name, description, price } = req.body;
    const image = req.file ? '/uploads/' + req.file.filename : null;
    if (!name) return res.status(400).json({ error: 'Название обязательно' });
    
    try {
        const result = await pool.query(
            'INSERT INTO services (name, description, price, image) VALUES ($1, $2, $3, $4) RETURNING id',
            [name, description || '', price || 0, image]
        );
        res.json({ id: result.rows[0].id, message: 'Услуга добавлена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/services/:id', isAdmin, upload.single('image'), async (req, res) => {
    const { name, description, price } = req.body;
    const id = req.params.id;
    const image = req.file ? '/uploads/' + req.file.filename : null;
    
    let sql = 'UPDATE services SET name = $1, description = $2, price = $3';
    let params = [name, description || '', price || 0];
    
    if (image) {
        sql += ', image = $4 WHERE id = $5';
        params.push(image, id);
    } else {
        sql += ' WHERE id = $4';
        params.push(id);
    }
    
    try {
        await pool.query(sql, params);
        res.json({ message: 'Услуга обновлена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/services/:id', isAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM services WHERE id = $1', [req.params.id]);
        res.json({ message: 'Услуга удалена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/news', isAdmin, async (req, res) => {
    const { title, content } = req.body;
    if (!title || !content) return res.status(400).json({ error: 'Заголовок и содержание обязательны' });
    
    try {
        const result = await pool.query('INSERT INTO news (title, content) VALUES ($1, $2) RETURNING id', [title, content]);
        res.json({ id: result.rows[0].id, message: 'Новость добавлена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/news/:id', isAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM news WHERE id = $1', [req.params.id]);
        res.json({ message: 'Новость удалена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/vacancies', isAdmin, async (req, res) => {
    const { title, description, requirements, salary } = req.body;
    if (!title || !description) return res.status(400).json({ error: 'Название и описание обязательны' });
    
    try {
        const result = await pool.query(
            'INSERT INTO vacancies (title, description, requirements, salary) VALUES ($1, $2, $3, $4) RETURNING id',
            [title, description, requirements || '', salary || 'договорная']
        );
        res.json({ id: result.rows[0].id, message: 'Вакансия добавлена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/vacancies/:id', isAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM vacancies WHERE id = $1', [req.params.id]);
        res.json({ message: 'Вакансия удалена' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/photos', isAdmin, upload.single('image'), async (req, res) => {
    const { title } = req.body;
    const image = req.file ? '/uploads/' + req.file.filename : null;
    if (!image) return res.status(400).json({ error: 'Изображение обязательно' });
    
    try {
        const result = await pool.query('INSERT INTO photos (title, image) VALUES ($1, $2) RETURNING id', [title || '', image]);
        res.json({ id: result.rows[0].id, message: 'Фото добавлено' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/photos/:id', isAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM photos WHERE id = $1', [req.params.id]);
        res.json({ message: 'Фото удалено' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/photos/:id', isAdmin, async (req, res) => {
    const { title } = req.body;
    try {
        await pool.query('UPDATE photos SET title = $1 WHERE id = $2', [title, req.params.id]);
        res.json({ message: 'Название обновлено' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ============================================
// DASHBOARDS
// ============================================
app.get('/admin/dashboard', (req, res) => {
    if (!req.session.userId || req.session.role !== 'admin') return res.redirect('/login.html');
    res.sendFile(path.join(__dirname, 'public/admin-dashboard.html'));
});

app.get('/master/dashboard', (req, res) => {
    if (!req.session.userId || (req.session.role !== 'master' && req.session.role !== 'admin')) return res.redirect('/login.html');
    res.sendFile(path.join(__dirname, 'public/master-dashboard.html'));
});

// ============================================
// ЗАПУСК СЕРВЕРА
// ============================================
// Инициализация базы данных
initDb().catch(console.error);

// Запуск сервера
app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🚀 Сервер запущен на порту ${PORT}`);
    console.log('\n📝 Учётные данные:');
    console.log('   👑 Администратор: admin@example.com / admin123');
    console.log('   🔧 Мастер: master@example.com / master123');
    console.log('   👤 Пользователь: user@example.com / user123');
    console.log('\n🤖 AI-помощник работает в fallback-режиме\n');
});
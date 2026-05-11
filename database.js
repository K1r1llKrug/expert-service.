const { Pool } = require('pg');

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false }
});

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

async function initDb() {
    console.log('🔄 Инициализация PostgreSQL...');
    
    await query(`CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        email VARCHAR(100) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        role VARCHAR(20) DEFAULT 'user',
        avatar VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    
    await query(`CREATE TABLE IF NOT EXISTS services (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        price DECIMAL(10,2) DEFAULT 0,
        image VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    
    await query(`CREATE TABLE IF NOT EXISTS requests (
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
    )`);
    
    await query(`CREATE TABLE IF NOT EXISTS reviews (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        user_name VARCHAR(100) NOT NULL,
        rating INTEGER DEFAULT 5,
        comment TEXT NOT NULL,
        master_response TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    
    await query(`CREATE TABLE IF NOT EXISTS news (
        id SERIAL PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        content TEXT NOT NULL,
        image VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    
    await query(`CREATE TABLE IF NOT EXISTS vacancies (
        id SERIAL PRIMARY KEY,
        title VARCHAR(100) NOT NULL,
        description TEXT NOT NULL,
        requirements TEXT,
        salary VARCHAR(100),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    
    await query(`CREATE TABLE IF NOT EXISTS photos (
        id SERIAL PRIMARY KEY,
        title VARCHAR(200),
        image VARCHAR(255) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`);
    
    const bcrypt = require('bcryptjs');
    const hashedAdmin = await bcrypt.hash('admin123', 10);
    await query(`INSERT INTO users (id, name, email, password, role, avatar) 
        VALUES (1, 'Администратор', 'admin@example.com', $1, 'admin', '/uploads/default-avatar.png')
        ON CONFLICT (id) DO NOTHING`, [hashedAdmin]);
    
    const hashedMaster = await bcrypt.hash('master123', 10);
    await query(`INSERT INTO users (id, name, email, password, role, avatar) 
        VALUES (2, 'Иван Мастеров', 'master@example.com', $1, 'master', '/uploads/default-avatar.png')
        ON CONFLICT (id) DO NOTHING`, [hashedMaster]);
    
    const hashedUser = await bcrypt.hash('user123', 10);
    await query(`INSERT INTO users (id, name, email, password, role, avatar) 
        VALUES (3, 'Тестовый Пользователь', 'user@example.com', $1, 'user', '/uploads/default-avatar.png')
        ON CONFLICT (id) DO NOTHING`, [hashedUser]);
    
    console.log('✅ PostgreSQL база данных готова!');
}

module.exports = { query, get, run, initDb };
const express = require('express');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 5000;

// Security Setup - In production, use environment variables!
const ADMIN_USER = process.env.ADMIN_USER || "admin";
const ADMIN_PASS = process.env.ADMIN_PASS || "admin123";
const SECRET_TOKEN = process.env.SECRET_TOKEN || "dressup_super_secret_token_2025";

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage: storage });

// Database Setup - Using SQLite
const dbPath = path.join(__dirname, 'database.sqlite');
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) console.error('❌ Database connection error:', err);
  else console.log('✅ Connected to SQLite database');
});

// Create Tables
function initializeDatabase() {
  db.serialize(() => {
    db.run(`
      CREATE TABLE IF NOT EXISTS products (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        category TEXT,
        price INTEGER,
        originalPrice INTEGER,
        discount INTEGER,
        rating REAL,
        image TEXT,
        sizes TEXT,
        description TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        customer_name TEXT,
        phone TEXT,
        email TEXT,
        address TEXT,
        payment_method TEXT,
        items TEXT,
        total_amount INTEGER,
        status TEXT DEFAULT 'Pending',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        email TEXT,
        phone TEXT,
        message TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    db.run(`
      CREATE TABLE IF NOT EXISTS subscribers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT UNIQUE,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    console.log('✅ SQLite tables created successfully');
  });
}

// Authentication Middleware
function verifyToken(req, res, next) {
  const token = req.headers['authorization'];
  if (token === SECRET_TOKEN) {
    next();
  } else {
    res.status(401).json({ error: "Unauthorized access! Please login." });
  }
}

// Helper function for database queries
function dbRun(sql, params) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function dbGet(sql, params) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function dbAll(sql, params) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

// Initialize database
initializeDatabase();

// API ROUTES

// Login Route
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    res.json({ success: true, token: SECRET_TOKEN });
  } else {
    res.status(401).json({ success: false, message: "Invalid Credentials" });
  }
});

// --- PRODUCT ROUTES ---

// Get all products (Public - anyone can view)
app.get('/api/products', async (req, res) => {
  try {
    const result = await dbAll('SELECT * FROM products ORDER BY id');
    const products = result.map(row => ({
      ...row,
      sizes: row.sizes ? row.sizes.split(',').map(s => s.trim()) : []
    }));
    res.json(products);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Add a new product (Protected - admin only)
app.post('/api/products', verifyToken, upload.single('image'), async (req, res) => {
  const { name, category, price, originalPrice, discount, rating, sizes, description, image } = req.body;
  const imagePath = req.file ? `http://localhost:5000/uploads/${req.file.filename}` : (image || null);

  try {
    const result = await dbRun(
      `INSERT INTO products (name, category, price, originalPrice, discount, rating, image, sizes, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [name, category, price, originalPrice || price, discount || 0, rating || 5.0, imagePath, sizes, description]
    );
    res.json({ id: result.lastID, message: 'Product added successfully!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update a product (Protected - admin only)
app.put('/api/products/:id', verifyToken, upload.single('image'), async (req, res) => {
  const { name, category, price, originalPrice, discount, rating, sizes, description, image } = req.body;
  const imagePath = req.file ? `http://localhost:5000/uploads/${req.file.filename}` : (image || undefined);

  try {
    let updateFields = [];
    let updateValues = [];

    if (name) { updateFields.push('name = ?'); updateValues.push(name); }
    if (category) { updateFields.push('category = ?'); updateValues.push(category); }
    if (price) { updateFields.push('price = ?'); updateValues.push(price); }
    if (originalPrice) { updateFields.push('originalPrice = ?'); updateValues.push(originalPrice); }
    if (discount !== undefined) { updateFields.push('discount = ?'); updateValues.push(discount); }
    if (rating !== undefined) { updateFields.push('rating = ?'); updateValues.push(rating); }
    if (imagePath) { updateFields.push('image = ?'); updateValues.push(imagePath); }
    if (sizes) { updateFields.push('sizes = ?'); updateValues.push(sizes); }
    if (description) { updateFields.push('description = ?'); updateValues.push(description); }

    if (updateFields.length === 0) {
      return res.status(400).json({ error: "No fields to update" });
    }

    updateValues.push(req.params.id);
    const query = `UPDATE products SET ${updateFields.join(", ")} WHERE id = ?`;

    await dbRun(query, updateValues);
    res.json({ message: 'Product updated successfully!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a product (Protected - admin only)
app.delete('/api/products/:id', verifyToken, async (req, res) => {
  try {
    await dbRun('DELETE FROM products WHERE id = ?', [req.params.id]);
    res.json({ message: 'Product deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- ORDER ROUTES ---

// Submit a new order (Public)
app.post('/api/orders', async (req, res) => {
  const { customer_name, phone, email, address, payment_method, items, total_amount } = req.body;

  if (!customer_name || !phone || !items || !total_amount) {
    return res.status(400).json({ error: "Missing required order details." });
  }

  const itemsString = JSON.stringify(items);

  try {
    const result = await dbRun(
      `INSERT INTO orders (customer_name, phone, email, address, payment_method, items, total_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [customer_name, phone, email, address, payment_method, itemsString, total_amount]
    );
    res.json({ id: result.lastID, message: 'Order placed successfully!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all orders (Protected - admin only)
app.get('/api/orders', verifyToken, async (req, res) => {
  try {
    const result = await dbAll('SELECT * FROM orders ORDER BY created_at DESC');
    const orders = result.map(row => ({ ...row, items: JSON.parse(row.items) }));
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get single order by ID (Public - for order tracking)
app.get('/api/orders/:id', async (req, res) => {
  try {
    const order = await dbGet('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }
    order.items = JSON.parse(order.items);
    res.json(order);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Update order status (Protected - admin only)
app.put('/api/orders/:id', verifyToken, async (req, res) => {
  const { status } = req.body;
  try {
    await dbRun('UPDATE orders SET status = ? WHERE id = ?', [status, req.params.id]);
    res.json({ message: 'Order status updated' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete an order (Protected - admin only)
app.delete('/api/orders/:id', verifyToken, async (req, res) => {
  try {
    await dbRun('DELETE FROM orders WHERE id = ?', [req.params.id]);
    res.json({ message: 'Order deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- CONTACT ROUTES ---

// Submit a new contact message (Public)
app.post('/api/contacts', async (req, res) => {
  const { name, email, phone, message } = req.body;

  if (!name || !email || !message) {
    return res.status(400).json({ error: "Missing required contact details." });
  }

  try {
    await dbRun(
      'INSERT INTO contacts (name, email, phone, message) VALUES (?, ?, ?, ?)',
      [name, email, phone, message]
    );
    res.json({ message: 'Message received! We will contact you soon.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get all contact messages (Protected - admin only)
app.get('/api/contacts', verifyToken, async (req, res) => {
  try {
    const result = await dbAll('SELECT * FROM contacts ORDER BY created_at DESC');
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete a contact message (Protected - admin only)
app.delete('/api/contacts/:id', verifyToken, async (req, res) => {
  try {
    await dbRun('DELETE FROM contacts WHERE id = ?', [req.params.id]);
    res.json({ message: 'Contact message deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- NEWSLETTER SUBSCRIPTION ROUTES ---

// Subscribe to newsletter (Public)
app.post('/api/subscribe', async (req, res) => {
  const { email } = req.body;

  if (!email) {
    return res.status(400).json({ error: "Email is required." });
  }

  try {
    await dbRun('INSERT INTO subscribers (email) VALUES (?)', [email]);
    res.json({ message: 'Successfully subscribed to newsletter!' });
  } catch (err) {
    if (err.message.includes('UNIQUE constraint')) {
      res.status(400).json({ error: "This email is already subscribed." });
    } else {
      res.status(500).json({ error: err.message });
    }
  }
});

// Get all subscribers (Protected - admin only)
app.get('/api/subscribers', verifyToken, async (req, res) => {
  try {
    const result = await dbAll('SELECT * FROM subscribers ORDER BY created_at DESC');
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => console.log(`Backend Server running on http://localhost:${PORT}`));
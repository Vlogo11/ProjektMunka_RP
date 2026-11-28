require('dotenv').config();
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const { runMigrations } = require('./migrate');

const app = express();
const db = mysql.createPool({
  host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'autout', connectionLimit: 10, dateStrings: true
});
const RENTAL_PENDING = 'függőben';
const RENTAL_WAITING_PAYMENT = 'fizetésre vár';
const RENTAL_APPROVED = 'jóváhagyva';
const RENTAL_REJECTED = 'elutasítva';
const PURCHASE_PENDING = 'függőben';
const PURCHASE_APPROVED = 'jóváhagyva';
const PURCHASE_REJECTED = 'elutasítva';

app.disable('x-powered-by');
app.use(express.json({ limit: '20kb' }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'csak-helyi-fejlesztesre-valo-titok',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 86400000 }
}));
app.use(express.static('public'));

const route = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const signedIn = (req, res, next) => req.session.user ? next() : res.status(401).json({ error: 'Előbb jelentkezz be!' });
const adminOnly = (req, res, next) => req.session.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Ehhez rendszergazdai jogosultság kell.' });
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
function price(start, end, daily) {
  const days = (Date.parse(end) - Date.parse(start)) / 86400000;
  return { days, total: Math.round(days * daily * (days >= 30 ? 0.8 : days >= 7 ? 0.9 : 1)) };
}
async function notify(conn, userId, type, message) {
  await conn.execute('INSERT INTO notifications (user_id,type,message) VALUES (?,?,?)', [userId, type, message]);
}
function sessionUser(row) {
  return { id: row.id, name: row.name, role: row.role || 'user' };
}
function validAdminBootstrap() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  return email && password && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && password.length >= 12 && Buffer.byteLength(password) <= 72;
}
async function initializeAdmin() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  if (!email && !password) {
    console.warn('Admin bootstrap skipped: set ADMIN_EMAIL and a 12+ character ADMIN_PASSWORD to create the first admin.');
    return;
  }
  if (!validAdminBootstrap()) {
    throw new Error('ADMIN_EMAIL must be valid and ADMIN_PASSWORD must be 12–72 bytes; no admin was initialized.');
  }
  const [existing] = await db.execute('SELECT id,password_hash,role FROM users WHERE email=?', [email]);
  if (existing[0]) {
    if (!await bcrypt.compare(password, existing[0].password_hash)) {
      throw new Error('The configured ADMIN_EMAIL already exists but ADMIN_PASSWORD does not match; its role was not changed.');
    }
    if (existing[0].role !== 'admin') await db.execute("UPDATE users SET role='admin' WHERE id=?", [existing[0].id]);
    console.log('Configured administrator verified. Remove ADMIN_PASSWORD from the environment after first setup.');
    return;
  }
  const name = String(process.env.ADMIN_NAME || 'Rendszergazda').trim().slice(0, 100) || 'Rendszergazda';
  await db.execute('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)', [name, email, await bcrypt.hash(password, 12), 'admin']);
  console.log('Administrator created from environment configuration. Remove ADMIN_PASSWORD from the environment after first setup.');
}

app.get('/api/cars', route(async (req, res) => {
  const [cars] = await db.query('SELECT cars.*, categories.name AS category FROM cars JOIN categories ON categories.id=cars.category_id WHERE cars.available=1 ORDER BY cars.id');
  res.json(cars);
}));
app.post('/api/register', route(async (req, res) => {
  const name = String(req.body.name || '').trim(), email = String(req.body.email || '').trim().toLowerCase(), password = String(req.body.password || '');
  if (name.length < 2 || name.length > 100 || email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || Buffer.byteLength(password) > 72) return res.status(400).json({ error: 'Adj meg nevet, érvényes e-mailt és legalább 8 karakteres jelszót!' });
  try {
    await db.execute('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)', [name, email, await bcrypt.hash(password, 10)]);
    res.status(201).json({ message: 'Sikeres regisztráció. Jelentkezz be!' });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ez az e-mail már foglalt.' });
    throw error;
  }
}));
app.post('/api/login', route(async (req, res) => {
  const [rows] = await db.execute('SELECT * FROM users WHERE email=?', [String(req.body.email || '').trim().toLowerCase()]);
  if (!rows[0] || !(await bcrypt.compare(String(req.body.password || ''), rows[0].password_hash))) return res.status(401).json({ error: 'Hibás e-mail vagy jelszó.' });
  req.session.regenerate(error => {
    if (error) return res.status(500).json({ error: 'A bejelentkezés nem sikerült.' });
    req.session.user = sessionUser(rows[0]);
    res.json(req.session.user);
  });
}));
app.post('/api/logout', signedIn, (req, res) => req.session.destroy(() => res.json({ message: 'Kijelentkeztél.' })));
app.get('/api/me', (req, res) => res.json(req.session.user || null));

app.post('/api/rentals', signedIn, route(async (req, res) => {
  const { carId, start, end } = req.body;
  if (!validId(carId) || !validDate(start) || !validDate(end) || start < new Date().toISOString().slice(0, 10) || end <= start || (Date.parse(end) - Date.parse(start)) / 86400000 > 365) return res.status(400).json({ error: 'Adj meg érvényes, legfeljebb 365 napos időszakot!' });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[car]] = await conn.execute('SELECT * FROM cars WHERE id=? AND available=1 FOR UPDATE', [carId]);
    if (!car) { await conn.rollback(); return res.status(404).json({ error: 'Az autó nem elérhető.' }); }
    const [overlap] = await conn.execute("SELECT id FROM rentals WHERE car_id=? AND status NOT IN ('lemondva','elutasítva') AND start_date < ? AND end_date > ?", [carId, end, start]);
    if (overlap.length) { await conn.rollback(); return res.status(409).json({ error: 'Az autó ebben az időszakban foglalt.' }); }
    const { total } = price(start, end, car.daily_price);
    await conn.execute('INSERT INTO rentals (user_id,car_id,start_date,end_date,daily_price,total,status) VALUES (?,?,?,?,?,?,?)', [req.session.user.id, carId, start, end, car.daily_price, total, RENTAL_PENDING]);
    await conn.commit();
    res.status(201).json({ message: `Foglalási igény rögzítve: ${total.toLocaleString('hu-HU')} Ft. Jóváhagyás után tudsz fizetni.` });
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}));
app.post('/api/purchases', signedIn, route(async (req, res) => {
  if (!validId(req.body.carId)) return res.status(400).json({ error: 'Érvényes autót válassz.' });
  const [result] = await db.execute('INSERT INTO purchase_requests (user_id,car_id,status) SELECT ?,id,? FROM cars WHERE id=? AND available=1', [req.session.user.id, PURCHASE_PENDING, req.body.carId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Az autó nem elérhető.' });
  res.status(201).json({ message: 'Érdeklődésedet rögzítettük. Jóváhagyás után értesítünk; ez nem jelent vásárlást.' });
}));
app.get('/api/history', signedIn, route(async (req, res) => {
  const [rentals] = await db.execute(`SELECT r.*,c.brand,c.model,p.status AS payment_status,p.payment_reference,p.payment_method,p.simulated_at
    FROM rentals r JOIN cars c ON c.id=r.car_id LEFT JOIN payments p ON p.rental_id=r.id WHERE r.user_id=? ORDER BY r.id DESC`, [req.session.user.id]);
  const [purchases] = await db.execute(`SELECT p.*,c.brand,c.model, c.sale_price,
    pp.status AS payment_status, pp.payment_reference, pp.payment_method, pp.simulated_at
    FROM purchase_requests p JOIN cars c ON c.id=p.car_id
    LEFT JOIN purchase_payments pp ON pp.purchase_id=p.id
    WHERE p.user_id=? ORDER BY p.id DESC`, [req.session.user.id]);
  res.json({ rentals, purchases });
}));
app.get('/api/notifications', signedIn, route(async (req, res) => {
  const [rows] = await db.execute('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT 30', [req.session.user.id]);
  res.json(rows);
}));
app.post('/api/notifications/read', signedIn, route(async (req, res) => {
  await db.execute('UPDATE notifications SET is_read=TRUE WHERE user_id=? AND is_read=FALSE', [req.session.user.id]);
  res.json({ message: 'Értesítések olvasottnak jelölve.' });
}));
app.post('/api/payments/rentals/:rentalId', signedIn, route(async (req, res) => {
  const rentalId = Number(req.params.rentalId);
  const paymentMethod = String(req.body.paymentMethod || 'bankkártya');
  if (!validId(rentalId) || !['bankkártya', 'átutalás'].includes(paymentMethod)) return res.status(400).json({ error: 'Érvényes szimulált fizetési módot válassz.' });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[payment]] = await conn.execute('SELECT * FROM payments WHERE rental_id=? AND user_id=? FOR UPDATE', [rentalId, req.session.user.id]);
    if (!payment) { await conn.rollback(); return res.status(404).json({ error: 'Ehhez a foglaláshoz nincs fizetési kérés.' }); }
    if (payment.status !== 'függőben') { await conn.rollback(); return res.status(409).json({ error: 'Ezt a fizetést már feldolgoztuk.' }); }
    const [[rental]] = await conn.execute('SELECT * FROM rentals WHERE id=? AND user_id=? FOR UPDATE', [rentalId, req.session.user.id]);
    if (!rental || rental.status !== RENTAL_WAITING_PAYMENT) { await conn.rollback(); return res.status(409).json({ error: 'Ez a foglalás jelenleg nem fizethető.' }); }
    const reference = `SIM-${crypto.randomUUID().toUpperCase()}`;
    await conn.execute("UPDATE payments SET status='sikeres', payment_method=?, payment_reference=?, simulated_at=NOW() WHERE id=?", [paymentMethod, reference, payment.id]);
    await conn.execute('UPDATE rentals SET status=? WHERE id=?', [RENTAL_APPROVED, rental.id]);
    await notify(conn, req.session.user.id, 'fizetés', `A szimulált fizetés sikeres. Hivatkozás: ${reference}. Foglalásod jóváhagyva.`);
    await conn.commit();
    res.json({ message: `Szimulált fizetés sikeres: ${payment.amount.toLocaleString('hu-HU')} Ft.`, reference });
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}));

app.post('/api/payments/purchases/:purchaseId', signedIn, route(async (req, res) => {
  const purchaseId = Number(req.params.purchaseId);
  const paymentMethod = String(req.body.paymentMethod || 'bankkártya');
  if (!validId(purchaseId) || !['bankkártya', 'átutalás'].includes(paymentMethod)) {
    return res.status(400).json({ error: 'Érvényes szimulált fizetési módot válassz.' });
  }
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[purchase]] = await conn.execute(
      `SELECT p.*, c.brand, c.model, c.sale_price
       FROM purchase_requests p JOIN cars c ON c.id=p.car_id
       WHERE p.id=? AND p.user_id=? FOR UPDATE`,
      [purchaseId, req.session.user.id]
    );
    if (!purchase || purchase.status !== PURCHASE_APPROVED) {
      await conn.rollback();
      return res.status(409).json({ error: 'Ez a vásárlás még nem fizethető.' });
    }
    const [[existing]] = await conn.execute(
      'SELECT * FROM purchase_payments WHERE purchase_id=? FOR UPDATE',
      [purchaseId]
    );
    if (existing && existing.status !== 'függőben') {
      await conn.rollback();
      return res.status(409).json({ error: 'Ezt a vásárlást már kifizettük.' });
    }
    const reference = `CAR-${crypto.randomUUID().toUpperCase()}`;
    if (existing) {
      await conn.execute(
        "UPDATE purchase_payments SET status='sikeres', payment_method=?, payment_reference=?, simulated_at=NOW() WHERE id=?",
        [paymentMethod, reference, existing.id]
      );
    } else {
      await conn.execute(
        "INSERT INTO purchase_payments (user_id,purchase_id,amount,status,payment_method,payment_reference,simulated_at) VALUES (?,?,?,'sikeres',?,?,NOW())",
        [req.session.user.id, purchaseId, purchase.sale_price, paymentMethod, reference]
      );
    }
    const [carUpdate] = await conn.execute('UPDATE cars SET available=FALSE WHERE id=? AND available=TRUE', [purchase.car_id]);
    if (!carUpdate.affectedRows) {
      await conn.rollback();
      return res.status(409).json({ error: 'Az autó már nem elérhető vásárlásra.' });
    }
    await notify(conn, req.session.user.id, 'vásárlás', `${purchase.brand} ${purchase.model} vásárlása sikeres. Tranzakció: ${reference}.`);
    await conn.commit();
    res.json({ message: `Szimulált vásárlási fizetés sikeres: ${purchase.sale_price.toLocaleString('hu-HU')} Ft.`, reference });
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}));
app.get('/api/admin/requests', signedIn, adminOnly, route(async (req, res) => {
  const [rentals] = await db.query(`SELECT r.*,u.name AS user_name,u.email AS user_email,c.brand,c.model
    FROM rentals r JOIN users u ON u.id=r.user_id JOIN cars c ON c.id=r.car_id WHERE r.status=? ORDER BY r.created_at ASC`, [RENTAL_PENDING]);
  const [purchases] = await db.query(`SELECT p.*,u.name AS user_name,u.email AS user_email,c.brand,c.model,c.sale_price
    FROM purchase_requests p JOIN users u ON u.id=p.user_id JOIN cars c ON c.id=p.car_id WHERE p.status=? ORDER BY p.created_at ASC`, [PURCHASE_PENDING]);
  res.json({ rentals, purchases });
}));
app.post('/api/admin/rentals/:rentalId/:decision', signedIn, adminOnly, route(async (req, res) => {
  const rentalId = Number(req.params.rentalId), decision = req.params.decision;
  if (!validId(rentalId) || !['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Érvénytelen jóváhagyási művelet.' });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[rental]] = await conn.execute('SELECT r.*,c.brand,c.model FROM rentals r JOIN cars c ON c.id=r.car_id WHERE r.id=? FOR UPDATE', [rentalId]);
    if (!rental || rental.status !== RENTAL_PENDING) { await conn.rollback(); return res.status(409).json({ error: 'Ez a foglalási igény már feldolgozott vagy nem található.' }); }
    if (decision === 'approve') {
      await conn.execute('UPDATE rentals SET status=? WHERE id=?', [RENTAL_WAITING_PAYMENT, rental.id]);
      await conn.execute('INSERT INTO payments (user_id,rental_id,amount,status) VALUES (?,?,?,?)', [rental.user_id, rental.id, rental.total, 'függőben']);
      await notify(conn, rental.user_id, 'foglalás', `${rental.brand} ${rental.model} foglalása jóváhagyva. A fizetést most szimulálhatod.`);
    } else {
      await conn.execute('UPDATE rentals SET status=? WHERE id=?', [RENTAL_REJECTED, rental.id]);
      await notify(conn, rental.user_id, 'foglalás', `${rental.brand} ${rental.model} foglalási igényét elutasítottuk.`);
    }
    await conn.commit();
    res.json({ message: decision === 'approve' ? 'Foglalás jóváhagyva, fizetésre vár.' : 'Foglalási igény elutasítva.' });
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}));
app.post('/api/admin/purchases/:purchaseId/:decision', signedIn, adminOnly, route(async (req, res) => {
  const purchaseId = Number(req.params.purchaseId), decision = req.params.decision;
  if (!validId(purchaseId) || !['approve', 'reject'].includes(decision)) return res.status(400).json({ error: 'Érvénytelen jóváhagyási művelet.' });
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [[purchase]] = await conn.execute('SELECT p.*,c.brand,c.model,c.available FROM purchase_requests p JOIN cars c ON c.id=p.car_id WHERE p.id=? FOR UPDATE', [purchaseId]);
    if (!purchase || purchase.status !== PURCHASE_PENDING) { await conn.rollback(); return res.status(409).json({ error: 'Ez a vásárlási érdeklődés már feldolgozott vagy nem található.' }); }
    if (decision === 'approve' && !purchase.available) { await conn.rollback(); return res.status(409).json({ error: 'Az autó már nem elérhető vásárlásra.' }); }
    if (decision === 'approve') {
      const [otherApproved] = await conn.execute("SELECT id FROM purchase_requests WHERE car_id=? AND status='jóváhagyva' AND id<>? FOR UPDATE", [purchase.car_id, purchase.id]);
      if (otherApproved.length) { await conn.rollback(); return res.status(409).json({ error: 'Ehhez az autóhoz már van jóváhagyott vásárlási kérés.' }); }
    }
    const status = decision === 'approve' ? PURCHASE_APPROVED : PURCHASE_REJECTED;
    await conn.execute('UPDATE purchase_requests SET status=? WHERE id=?', [status, purchase.id]);
    await notify(conn, purchase.user_id, 'vásárlás', decision === 'approve' ? `${purchase.brand} ${purchase.model} vásárlási érdeklődését jóváhagytuk. A szimulált fizetést most indíthatod.` : `${purchase.brand} ${purchase.model} vásárlási érdeklődését elutasítottuk.`);
    await conn.commit();
    res.json({ message: decision === 'approve' ? 'Vásárlási érdeklődés jóváhagyva.' : 'Vásárlási érdeklődés elutasítva.' });
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}));

app.get('/api/reviews/:carId', route(async (req, res) => {
  const [rows] = await db.execute('SELECT r.rating,r.text,r.created_at,u.name FROM reviews r JOIN users u ON u.id=r.user_id WHERE r.car_id=? ORDER BY r.id DESC LIMIT 30', [req.params.carId]);
  res.json(rows);
}));
app.post('/api/reviews', signedIn, route(async (req, res) => {
  const rating = Number(req.body.rating), text = String(req.body.text || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || text.length < 3 || text.length > 1000 || !validId(req.body.carId)) return res.status(400).json({ error: 'Adj meg 1–5 értékelést és legalább 3 karakteres véleményt!' });
  const [result] = await db.execute('INSERT INTO reviews (user_id,car_id,rating,text) SELECT ?,id,?,? FROM cars WHERE id=?', [req.session.user.id, rating, text, req.body.carId]);
  if (!result.affectedRows) return res.status(404).json({ error: 'Az autó nem található.' });
  res.status(201).json({ message: 'Véleményedet elmentettük.' });
}));
app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ error: 'Hiba történt. Ellenőrizd az adatbázis kapcsolatát.' });
});

async function start() {
  await runMigrations({ logger: console });
  await initializeAdmin();
  app.listen(Number(process.env.PORT || 3000), () => console.log(`Az oldal fut: http://localhost:${process.env.PORT || 3000}`));
}
if (require.main === module) {
  start().catch(error => {
    console.error('A szerver nem indult el:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { app, db, initializeAdmin, price, start };

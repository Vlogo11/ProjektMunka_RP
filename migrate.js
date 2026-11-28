require('dotenv').config();
const mysql = require('mysql2/promise');

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'autout',
  multipleStatements: false
};

async function hasColumn(db, table, column) {
  const [rows] = await db.execute(
    'SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
    [table, column]
  );
  return rows.length > 0;
}

async function addColumnIfMissing(db, table, column, definition) {
  if (!await hasColumn(db, table, column)) await db.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
}

const migrations = [
  {
    id: '001_admin_approvals_rental_payments',
    async up(db) {
      await addColumnIfMissing(db, 'users', 'role', "VARCHAR(20) NOT NULL DEFAULT 'user'");
      await db.query(`CREATE TABLE IF NOT EXISTS notifications (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        type VARCHAR(40) NOT NULL,
        message VARCHAR(500) NOT NULL,
        is_read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        INDEX notifications_user_created (user_id, created_at)
      ) ENGINE=InnoDB`);
      await db.query(`CREATE TABLE IF NOT EXISTS payments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        rental_id INT NOT NULL,
        amount INT NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'függőben',
        payment_method VARCHAR(30) NULL,
        payment_reference VARCHAR(80) NULL UNIQUE,
        simulated_at TIMESTAMP NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (rental_id) REFERENCES rentals(id) ON DELETE CASCADE,
        UNIQUE KEY payments_rental_unique (rental_id),
        INDEX payments_user_created (user_id, created_at)
      ) ENGINE=InnoDB`);
    }
  },
  {
    id: '002_additional_seed_cars',
    async up(db) {
      await db.query(`INSERT IGNORE INTO cars
        (id,category_id,brand,model,year,fuel,transmission,mileage,daily_price,sale_price,image_url,available) VALUES
        (4,1,'Mazda','3',2023,'Benzin','Manuális',18000,18000,9290000,'https://images.unsplash.com/photo-1494905998402-395d579af36f?auto=format&fit=crop&w=1000&q=80',TRUE),
        (5,2,'Kia','Sportage',2023,'Hibrid','Automata',22000,26000,12490000,'https://images.unsplash.com/photo-1503736334956-4c8f8e92946d?auto=format&fit=crop&w=1000&q=80',TRUE),
        (6,3,'Tesla','Model 3',2022,'Elektromos','Automata',31000,29000,13990000,'https://images.unsplash.com/photo-1560958089-b8a1929cea89?auto=format&fit=crop&w=1000&q=80',TRUE),
        (7,1,'Volkswagen','Golf',2021,'Benzin','Manuális',49000,17000,8290000,'https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&w=1000&q=80',TRUE),
        (8,2,'Volvo','XC40',2022,'Hibrid','Automata',39000,30000,15490000,'https://images.unsplash.com/photo-1551830820-330a71b99659?auto=format&fit=crop&w=1000&q=80',TRUE)`);
    }
  },
  {
    id: '003_purchase_payments',
    async up(db) {
      await db.query(`CREATE TABLE IF NOT EXISTS purchase_payments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        purchase_id INT NOT NULL,
        amount INT NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'függőben',
        payment_method VARCHAR(30) NULL,
        payment_reference VARCHAR(80) NULL UNIQUE,
        simulated_at TIMESTAMP NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (purchase_id) REFERENCES purchase_requests(id) ON DELETE CASCADE,
        UNIQUE KEY purchase_payments_unique (purchase_id),
        INDEX purchase_payments_user_created (user_id, created_at)
      ) ENGINE=InnoDB`);
    }
  }
];

async function runMigrations(options = {}) {
  const logger = options.logger || console;
  const db = options.db || await mysql.createConnection(config);
  const ownConnection = !options.db;
  try {
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      id VARCHAR(100) PRIMARY KEY,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB`);
    const [appliedRows] = await db.query('SELECT id FROM schema_migrations');
    const applied = new Set(appliedRows.map(row => row.id));
    for (const migration of migrations) {
      if (applied.has(migration.id)) continue;
      await db.beginTransaction();
      try {
        await migration.up(db);
        await db.execute('INSERT INTO schema_migrations (id) VALUES (?)', [migration.id]);
        await db.commit();
        logger.log(`Migration applied: ${migration.id}`);
      } catch (error) {
        await db.rollback();
        throw error;
      }
    }
  } finally {
    if (ownConnection) await db.end();
  }
}

if (require.main === module) {
  runMigrations().then(() => console.log('Database migrations completed.')).catch(error => {
    console.error('Database migration failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { migrations, runMigrations };

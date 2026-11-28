CREATE DATABASE IF NOT EXISTS autout CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE autout;
CREATE TABLE IF NOT EXISTS users (
 id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(100) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE,
 password_hash VARCHAR(255) NOT NULL, role VARCHAR(20) NOT NULL DEFAULT 'user', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS categories (id INT AUTO_INCREMENT PRIMARY KEY, name VARCHAR(80) NOT NULL UNIQUE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS cars (
 id INT AUTO_INCREMENT PRIMARY KEY, category_id INT NOT NULL, brand VARCHAR(80) NOT NULL,
 model VARCHAR(80) NOT NULL, year SMALLINT NOT NULL, fuel VARCHAR(40) NOT NULL,
 transmission VARCHAR(40) NOT NULL, mileage INT NOT NULL, daily_price INT NOT NULL,
 sale_price INT NOT NULL, image_url VARCHAR(500), available BOOLEAN NOT NULL DEFAULT TRUE,
 FOREIGN KEY (category_id) REFERENCES categories(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS rentals (
 id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, car_id INT NOT NULL,
 start_date DATE NOT NULL, end_date DATE NOT NULL, daily_price INT NOT NULL, total INT NOT NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'függőben', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id), FOREIGN KEY (car_id) REFERENCES cars(id),
 INDEX rental_dates (car_id, start_date, end_date)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS purchase_requests (
 id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, car_id INT NOT NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'függőben', created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id), FOREIGN KEY (car_id) REFERENCES cars(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS reviews (
 id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, car_id INT NOT NULL,
 rating TINYINT NOT NULL, text VARCHAR(1000) NOT NULL, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id), FOREIGN KEY (car_id) REFERENCES cars(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS notifications (
 id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, type VARCHAR(40) NOT NULL,
 message VARCHAR(500) NOT NULL, is_read BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, INDEX notifications_user_created (user_id, created_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS payments (
 id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, rental_id INT NOT NULL, amount INT NOT NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'függőben', payment_method VARCHAR(30) NULL,
 payment_reference VARCHAR(80) NULL UNIQUE, simulated_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (rental_id) REFERENCES rentals(id) ON DELETE CASCADE,
 UNIQUE KEY payments_rental_unique (rental_id), INDEX payments_user_created (user_id, created_at)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS purchase_payments (
 id INT AUTO_INCREMENT PRIMARY KEY, user_id INT NOT NULL, purchase_id INT NOT NULL, amount INT NOT NULL,
 status VARCHAR(30) NOT NULL DEFAULT 'függőben', payment_method VARCHAR(30) NULL,
 payment_reference VARCHAR(80) NULL UNIQUE, simulated_at TIMESTAMP NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY (purchase_id) REFERENCES purchase_requests(id) ON DELETE CASCADE,
 UNIQUE KEY purchase_payments_unique (purchase_id), INDEX purchase_payments_user_created (user_id, created_at)
) ENGINE=InnoDB;
INSERT IGNORE INTO categories (id,name) VALUES (1,'Személyautó'),(2,'SUV'),(3,'Elektromos');
INSERT IGNORE INTO cars (id,category_id,brand,model,year,fuel,transmission,mileage,daily_price,sale_price,image_url) VALUES
(1,1,'Toyota','Corolla',2022,'Benzin','Automata',35000,16000,7990000,'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&w=1000&q=80'),
(2,2,'Škoda','Karoq',2021,'Dízel','Manuális',58000,22000,8990000,'https://images.unsplash.com/photo-1519641471654-76ce0107ad1b?auto=format&fit=crop&w=1000&q=80'),
(3,3,'Nissan','Leaf',2022,'Elektromos','Automata',27000,19000,7490000,'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&w=1000&q=80'),
(4,1,'Mazda','3',2023,'Benzin','Manuális',18000,18000,9290000,'https://images.unsplash.com/photo-1494905998402-395d579af36f?auto=format&fit=crop&w=1000&q=80'),
(5,2,'Kia','Sportage',2023,'Hibrid','Automata',22000,26000,12490000,'https://images.unsplash.com/photo-1503736334956-4c8f8e92946d?auto=format&fit=crop&w=1000&q=80'),
(6,3,'Tesla','Model 3',2022,'Elektromos','Automata',31000,29000,13990000,'https://images.unsplash.com/photo-1560958089-b8a1929cea89?auto=format&fit=crop&w=1000&q=80'),
(7,1,'Volkswagen','Golf',2021,'Benzin','Manuális',49000,17000,8290000,'https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&w=1000&q=80'),
(8,2,'Volvo','XC40',2022,'Hibrid','Automata',39000,30000,15490000,'https://images.unsplash.com/photo-1551830820-330a71b99659?auto=format&fit=crop&w=1000&q=80');

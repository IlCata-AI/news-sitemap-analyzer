-- Run this as MySQL root to create the database, user, and schema.
-- Usage: mysql -u root -p < setup.sql

CREATE DATABASE IF NOT EXISTS sitemap_analyzer
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Replace the password below before running in any shared/production environment.
CREATE USER IF NOT EXISTS 'sitemap_user'@'localhost' IDENTIFIED BY 'CHANGE_ME_STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON sitemap_analyzer.* TO 'sitemap_user'@'localhost';
FLUSH PRIVILEGES;

USE sitemap_analyzer;

CREATE TABLE IF NOT EXISTS users (
  uid VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Session storage used by express-session (express-mysql-session)
CREATE TABLE IF NOT EXISTS sessions (
  session_id VARCHAR(128) COLLATE utf8mb4_bin NOT NULL,
  expires INT(11) UNSIGNED NOT NULL,
  data MEDIUMTEXT COLLATE utf8mb4_bin,
  PRIMARY KEY (session_id)
) ENGINE=InnoDB;

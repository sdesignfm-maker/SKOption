'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const scrypt = require('node:util').promisify(crypto.scrypt);
const DAY = 86400;
const IST = 19800;
const token = () => crypto.randomBytes(32).toString('hex');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const dataPath = () => path.resolve(process.env.DATA_DIR || path.join(__dirname,'private'));

function windowFor(now) {
  const start = (Math.floor((now + IST) / DAY) + 1) * DAY - IST;
  return { start, end: start + 30 * DAY };
}

async function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  const key = await scrypt(password, salt, 64, { N:32768, r:8, p:3, maxmem:64*1024*1024 });
  return salt + '.' + key.toString('hex');
}
async function matches(password, stored) {
  const expected = stored || '0'.repeat(32) + '.' + '0'.repeat(128);
  const actual = await passwordHash(password, expected.split('.')[0]);
  return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected)) && !!stored;
}

function openStore(dir) {
  fs.mkdirSync(dir, { recursive:true, mode:0o700 });
  const db = new DatabaseSync(path.join(dir,'portal.sqlite'));
  db.exec(`
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=5000;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL,
      password TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, logins INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS courses(
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL, minutes INTEGER NOT NULL,
      fee INTEGER, asset TEXT, provider TEXT, published INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS enquiries(
      id INTEGER PRIMARY KEY, course INTEGER NOT NULL REFERENCES courses(id), created INTEGER NOT NULL,
      name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'New',
      granted INTEGER, amount INTEGER, note TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS access(
      user INTEGER REFERENCES users(id), course INTEGER REFERENCES courses(id),
      start INTEGER NOT NULL, end INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(user,course));
    CREATE TABLE IF NOT EXISTS history(
      id INTEGER PRIMARY KEY, user INTEGER REFERENCES users(id), time INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(
      id INTEGER PRIMARY KEY, sid TEXT UNIQUE NOT NULL, user INTEGER REFERENCES users(id),
      expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS streams(
      user INTEGER PRIMARY KEY REFERENCES users(id), sid TEXT REFERENCES sessions(sid) ON DELETE CASCADE,
      ticket TEXT UNIQUE NOT NULL, course INTEGER REFERENCES courses(id), seen INTEGER NOT NULL,
      expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS attempts(
      bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS progress(
      user INTEGER REFERENCES users(id), course INTEGER REFERENCES courses(id),
      position INTEGER NOT NULL, duration INTEGER NOT NULL, PRIMARY KEY(user,course));
    INSERT OR IGNORE INTO courses(id,title,description,minutes) VALUES
      (1,'Market foundations','Learn how markets work, how to read a price chart and what makes a price move.',60),
      (2,'Risk & probability','Explore uncertainty, probability and the way risk changes over time through everyday examples.',40);
  `);
  const run = (sql,...args) => db.prepare(sql).run(...args);
  const get = (sql,...args) => db.prepare(sql).get(...args);
  const all = (sql,...args) => db.prepare(sql).all(...args);
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return {db,run,get,all,transaction};
}

async function initAdmin(store, password) {
  if (password.length < 12 || password.length > 128) throw Error('Use 12 to 128 characters.');
  const hash = await passwordHash(password);
  store.transaction(() => {
    store.run(`INSERT INTO users(email,name,phone,password,admin) VALUES('webadmin','Webadmin','',?,1)
     ON CONFLICT(email) DO UPDATE SET password=excluded.password`, hash);
    store.run('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE admin=1)');
  });
}

module.exports = {openStore,initAdmin,windowFor,token,digest,DAY,passwordHash,matches,dataPath};

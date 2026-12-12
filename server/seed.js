const bcrypt = require('bcryptjs');
const { openDatabase } = require('./db');

(async () => {
  const db = await openDatabase();
  const passwordHash = await bcrypt.hash('ChangeMe123!', 12);
  await db.run("INSERT OR IGNORE INTO users (name,email,password_hash,role) VALUES (?,?,?,'ADMIN')", 'Evently Admin', 'admin@evently.local', passwordHash);
  const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await db.run('INSERT OR IGNORE INTO events (event_code,name,venue,category,starts_at,ticket_price,seats_available) VALUES (?,?,?,?,?,?,?)', 'WELCOME-2026', 'Welcome to Evently', 'City Auditorium', 'conference', startsAt, 799, 100);
  console.log('Seeded admin@evently.local / ChangeMe123! and a demo event.');
  await db.close();
})();

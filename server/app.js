const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { sendVerificationCode } = require('./mailer');
const { buildEventSearch } = require('./event-search');
const { openDatabase } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-me';
const future = value => new Date(value).getTime() > Date.now();
const validEvent = body => body && ['eventCode', 'name', 'venue', 'category', 'startsAt', 'ticketPrice', 'seatsAvailable'].every(key => body[key] !== undefined);

function tokenFor(user) { return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: '8h' }); }

function presentEvent(row) {
  return row && { id: row.id, eventCode: row.event_code, name: row.name, venue: row.venue, category: row.category, startsAt: row.starts_at, ticketPrice: row.ticket_price, seatsAvailable: row.seats_available };
}

async function createApp({ database, sendCode } = {}) {
  const db = database || await openDatabase();
  const app = express();
  app.use(cors());
  app.use(express.json());
  // One SQLite connection is shared; serialize requests so transaction statements cannot interleave.
  let previousRequest = Promise.resolve();
  app.use(async (req, res, next) => {
    const previous = previousRequest;
    let release;
    previousRequest = new Promise(resolve => { release = resolve; });
    await previous;
    let released = false;
    const done = () => { if (!released) { released = true; release(); } };
    res.once('finish', done); res.once('close', done);
    next();
  });
  const deliverCode = sendCode || sendVerificationCode;

  const authenticate = async (req, res, next) => {
    const raw = req.headers.authorization;
    if (!raw?.startsWith('Bearer ')) return res.status(401).json({ error: 'Authentication required' });
    try {
      const payload = jwt.verify(raw.slice(7), JWT_SECRET);
      req.user = await db.get('SELECT id, name, email, role FROM users WHERE id = ?', payload.sub);
      if (!req.user) return res.status(401).json({ error: 'User no longer exists' });
      next();
    } catch { return res.status(401).json({ error: 'Invalid or expired token' }); }
  };
  const adminOnly = (req, res, next) => req.user.role === 'ADMIN' ? next() : res.status(403).json({ error: 'Admin access required' });

  app.get('/health', (req, res) => res.json({ status: 'ok' }));
  app.post('/api/auth/register', async (req, res) => {
    const { name, email, password } = req.body;
    if (typeof name !== 'string' || !name.trim() || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 8) return res.status(400).json({ error: 'Name, valid email, and an 8-character password are required' });
    try {
      const normalized = email.trim().toLowerCase();
      if (await db.get('SELECT id FROM users WHERE email=?', normalized)) return res.status(409).json({ error: 'An account with that email already exists' });
      const previous = await db.get('SELECT created_at FROM registration_codes WHERE email=?', normalized);
      if (previous && Date.now() - previous.created_at < 60000) return res.status(429).json({ error: 'Please wait a minute before requesting another code' });
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const codeHash = crypto.createHmac('sha256', JWT_SECRET).update(`${normalized}:${code}`).digest('hex');
      const passwordHash = await bcrypt.hash(password, 12);
      await deliverCode(normalized, code);
      await db.run('INSERT OR REPLACE INTO registration_codes (email,name,password_hash,code_hash,expires_at,attempts,created_at) VALUES (?,?,?,?,?,0,?)', normalized,name.trim(),passwordHash,codeHash,Date.now()+600000,Date.now());
      res.status(202).json({ message: 'Verification code sent' });
    } catch (error) { res.status(503).json({ error: error.message === 'Email service is not configured' ? 'Email delivery is not configured. Set the SMTP settings in the backend .env file and restart the server.' : 'Unable to send verification email. Check the SMTP settings and try again.' }); }
  });
  app.post('/api/auth/verify-email', async (req, res) => {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body.code === 'string' ? req.body.code : '';
    const pending = await db.get('SELECT * FROM registration_codes WHERE email=?', email);
    if (!pending || pending.expires_at < Date.now() || pending.attempts >= 5) return res.status(400).json({ error: 'Code expired or unavailable. Request a new code.' });
    const actual = crypto.createHmac('sha256', JWT_SECRET).update(`${email}:${code}`).digest('hex');
    if (!crypto.timingSafeEqual(Buffer.from(actual, 'hex'), Buffer.from(pending.code_hash, 'hex'))) { await db.run('UPDATE registration_codes SET attempts=attempts+1 WHERE email=?', email); return res.status(400).json({ error: 'Invalid verification code' }); }
    try { const result = await db.run('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)', pending.name,email,pending.password_hash); await db.run('DELETE FROM registration_codes WHERE email=?', email); const user = await db.get('SELECT id,name,email,role FROM users WHERE id=?',result.lastID); res.status(201).json({ user, token: tokenFor(user) }); } catch { res.status(409).json({ error: 'An account with that email already exists' }); }
  });
  app.post('/api/auth/login', async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE email = ?', (req.body.email || '').toLowerCase());
    if (!user || !(await bcrypt.compare(req.body.password || '', user.password_hash))) return res.status(401).json({ error: 'Invalid email or password' });
    res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role }, token: tokenFor(user) });
  });

  app.get('/api/events', authenticate, async (req, res) => {
    const rows = await db.all('SELECT * FROM events WHERE starts_at > ? ORDER BY starts_at', new Date().toISOString());
    res.json(rows.map(presentEvent));
  });
  app.get('/api/events/search', authenticate, async (req, res) => {
    const { sql, values } = buildEventSearch(req.query);
    res.json((await db.all(sql, values)).map(presentEvent));
  });
  app.get('/api/events/:id/seating', authenticate, async (req, res) => {
    const event = await db.get('SELECT id FROM events WHERE id=?', req.params.id);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    const tiers = await db.all('SELECT id,name,price FROM seat_tiers WHERE event_id=? ORDER BY id', event.id);
    const seats = await db.all('SELECT id,tier_id AS tierId,label,booking_id IS NOT NULL AS reserved FROM seats WHERE event_id=? ORDER BY id', event.id);
    res.json({ tiers, seats });
  });
  app.put('/api/events/:id/seating', authenticate, adminOnly, async (req, res) => {
    const tiers = req.body.tiers;
    if (!Array.isArray(tiers) || !tiers.length || tiers.length > 20 || tiers.some(t => typeof t.name !== 'string' || !t.name.trim() || !Number.isInteger(t.price) || t.price < 0 || !Number.isInteger(t.rows) || t.rows < 1 || t.rows > 50 || !Number.isInteger(t.seatsPerRow) || t.seatsPerRow < 1 || t.seatsPerRow > 100)) return res.status(400).json({ error: 'Provide valid tiers, prices, rows and seats per row' });
    const event = await db.get('SELECT id FROM events WHERE id=?', req.params.id);
    if (!event) return res.status(404).json({ error: 'Event not found' });
    if (await db.get('SELECT id FROM bookings WHERE event_id=? LIMIT 1', event.id)) return res.status(409).json({ error: 'Cannot replace seating after bookings exist' });
    try {
      await db.exec('BEGIN IMMEDIATE');
      await db.run('DELETE FROM seat_tiers WHERE event_id=?', event.id);
      let total = 0;
      for (const tier of tiers) {
        const created = await db.run('INSERT INTO seat_tiers (event_id,name,price) VALUES (?,?,?)', event.id, tier.name.trim(), tier.price);
        for (let row = 1; row <= tier.rows; row++) for (let col = 1; col <= tier.seatsPerRow; col++) { await db.run('INSERT INTO seats (event_id,tier_id,label) VALUES (?,?,?)', event.id, created.lastID, `${tier.name.trim()}-${row}-${col}`); total++; }
      }
      await db.run('UPDATE events SET seats_available=? WHERE id=?', total, event.id);
      await db.exec('COMMIT'); res.json({ message: 'Seating updated', seatsAvailable: total });
    } catch { await db.exec('ROLLBACK'); res.status(400).json({ error: 'Unable to configure seating; tier names must be unique' }); }
  });
  app.post('/api/events', authenticate, adminOnly, async (req, res) => {
    const b = req.body;
    if (!validEvent(b) || !future(b.startsAt) || !Number.isInteger(b.seatsAvailable) || b.seatsAvailable < 0 || !Number.isInteger(b.ticketPrice) || b.ticketPrice < 0) return res.status(400).json({ error: 'Provide a future event with valid non-negative integer price and seats' });
    try { const result = await db.run('INSERT INTO events (event_code,name,venue,category,starts_at,ticket_price,seats_available) VALUES (?,?,?,?,?,?,?)', b.eventCode, b.name, b.venue, b.category, b.startsAt, b.ticketPrice, b.seatsAvailable); res.status(201).json(presentEvent(await db.get('SELECT * FROM events WHERE id = ?', result.lastID))); }
    catch (error) { res.status(error.message.includes('UNIQUE') ? 409 : 500).json({ error: error.message.includes('UNIQUE') ? 'Event code must be unique' : 'Unable to create event' }); }
  });
  app.put('/api/events/:id', authenticate, adminOnly, async (req, res) => {
    const current = await db.get('SELECT * FROM events WHERE id = ?', req.params.id); if (!current) return res.status(404).json({ error: 'Event not found' });
    if (req.body.seatsAvailable !== undefined && req.body.seatsAvailable !== current.seats_available && await db.get('SELECT id FROM seat_tiers WHERE event_id=? LIMIT 1', current.id)) return res.status(400).json({ error: 'Seat availability is managed by the seating layout' });
    const b = { eventCode: req.body.eventCode ?? current.event_code, name: req.body.name ?? current.name, venue: req.body.venue ?? current.venue, category: req.body.category ?? current.category, startsAt: req.body.startsAt ?? current.starts_at, ticketPrice: req.body.ticketPrice ?? current.ticket_price, seatsAvailable: req.body.seatsAvailable ?? current.seats_available };
    if (!future(b.startsAt) || !Number.isInteger(b.seatsAvailable) || b.seatsAvailable < 0 || !Number.isInteger(b.ticketPrice) || b.ticketPrice < 0) return res.status(400).json({ error: 'Invalid event details' });
    try { await db.run('UPDATE events SET event_code=?,name=?,venue=?,category=?,starts_at=?,ticket_price=?,seats_available=? WHERE id=?', b.eventCode,b.name,b.venue,b.category,b.startsAt,b.ticketPrice,b.seatsAvailable,req.params.id); res.json(presentEvent(await db.get('SELECT * FROM events WHERE id = ?', req.params.id))); }
    catch (error) { res.status(error.message.includes('UNIQUE') ? 409 : 500).json({ error: error.message.includes('UNIQUE') ? 'Event code must be unique' : 'Unable to update event' }); }
  });
  app.delete('/api/events/:id', authenticate, adminOnly, async (req, res) => { const result = await db.run('DELETE FROM events WHERE id = ?', req.params.id); result.changes ? res.status(204).end() : res.status(404).json({ error: 'Event not found' }); });
  app.post('/api/events/:id/add-seats', authenticate, adminOnly, async (req, res) => { const seats = req.body.seats; if (!Number.isInteger(seats) || seats < 1) return res.status(400).json({ error: 'Seats must be a positive whole number' }); if (await db.get('SELECT id FROM seat_tiers WHERE event_id=? LIMIT 1', req.params.id)) return res.status(400).json({ error: 'Seat availability is managed by the seating layout' }); const result = await db.run('UPDATE events SET seats_available = seats_available + ? WHERE id = ?', seats, req.params.id); result.changes ? res.json(presentEvent(await db.get('SELECT * FROM events WHERE id = ?', req.params.id))) : res.status(404).json({ error: 'Event not found' }); });
  app.post('/api/events/:id/book', authenticate, async (req, res) => {
    if (Array.isArray(req.body.seatIds)) {
      const ids = req.body.seatIds;
      if (!ids.length || ids.length > 100 || ids.some(id => !Number.isInteger(id) || id < 1) || new Set(ids).size !== ids.length) return res.status(400).json({ error: 'Select unique seats' });
      try {
        await db.exec('BEGIN IMMEDIATE');
        const event = await db.get('SELECT * FROM events WHERE id=?', req.params.id);
        if (!event) throw Object.assign(new Error('Event not found'), { status: 404 });
        if (!future(event.starts_at)) throw Object.assign(new Error('Past events cannot be booked'), { status: 400 });
        const seats = await db.all(`SELECT s.id,s.booking_id,t.price FROM seats s JOIN seat_tiers t ON t.id=s.tier_id WHERE s.event_id=? AND s.id IN (${ids.map(() => '?').join(',')})`, [event.id, ...ids]);
        if (seats.length !== ids.length) throw Object.assign(new Error('Seat not found for this event'), { status: 400 });
        if (seats.some(s => s.booking_id)) throw Object.assign(new Error('A selected seat is already booked'), { status: 409 });
        const total = seats.reduce((sum, seat) => sum + seat.price, 0);
        const booking = await db.run('INSERT INTO bookings (user_id,event_id,tickets,total_price) VALUES (?,?,?,?)', req.user.id,event.id,ids.length,total);
        await db.run(`UPDATE seats SET booking_id=? WHERE id IN (${ids.map(() => '?').join(',')})`, [booking.lastID, ...ids]);
        await db.run('UPDATE events SET seats_available=seats_available-? WHERE id=?', ids.length, event.id);
        await db.exec('COMMIT'); return res.status(201).json(await db.get('SELECT * FROM bookings WHERE id=?', booking.lastID));
      } catch (error) { try { await db.exec('ROLLBACK'); } catch {} return res.status(error.status || 500).json({ error: error.status ? error.message : 'Unable to book seats' }); }
    }
    if (await db.get('SELECT id FROM seat_tiers WHERE event_id=? LIMIT 1', req.params.id)) return res.status(400).json({ error: 'Select seats for this event' });
    const tickets = req.body.tickets; if (!Number.isInteger(tickets) || tickets < 1) return res.status(400).json({ error: 'Tickets must be a positive whole number' });
    await db.exec('BEGIN IMMEDIATE');
    try { const event = await db.get('SELECT * FROM events WHERE id = ?', req.params.id); if (!event) throw Object.assign(new Error('Event not found'), { status: 404 }); if (!future(event.starts_at)) throw Object.assign(new Error('Past events cannot be booked'), { status: 400 }); if (tickets > event.seats_available) throw Object.assign(new Error('Not enough seats available'), { status: 400 }); const result = await db.run('INSERT INTO bookings (user_id,event_id,tickets,total_price) VALUES (?,?,?,?)', req.user.id,event.id,tickets,event.ticket_price*tickets); await db.run('UPDATE events SET seats_available = seats_available - ? WHERE id = ?',tickets,event.id); await db.exec('COMMIT'); res.status(201).json(await db.get('SELECT * FROM bookings WHERE id = ?', result.lastID)); }
    catch (error) { await db.exec('ROLLBACK'); res.status(error.status || 500).json({ error: error.message || 'Unable to book event' }); }
  });
  app.get('/api/bookings/me', authenticate, async (req, res) => res.json(await db.all(`SELECT b.id,b.tickets,b.total_price AS totalPrice,b.booked_at AS bookedAt,b.status,e.name AS eventName,e.starts_at AS startsAt FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.user_id=? ORDER BY b.booked_at DESC`, req.user.id)));
  app.post('/api/bookings/:id/cancel', authenticate, async (req, res) => { await db.exec('BEGIN IMMEDIATE'); try { const booking = await db.get('SELECT b.*,e.starts_at FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.id=? AND b.user_id=?',req.params.id,req.user.id); if (!booking) throw Object.assign(new Error('Booking not found'),{status:404}); if (booking.status === 'CANCELLED') throw Object.assign(new Error('Booking has already been cancelled'),{status:400}); if (!future(booking.starts_at)) throw Object.assign(new Error('Bookings cannot be cancelled after an event starts'),{status:400}); await db.run("UPDATE bookings SET status='CANCELLED', cancelled_at=CURRENT_TIMESTAMP WHERE id=?",booking.id); await db.run('UPDATE seats SET booking_id=NULL WHERE booking_id=?',booking.id); await db.run('UPDATE events SET seats_available=seats_available+? WHERE id=?',booking.tickets,booking.event_id); await db.exec('COMMIT'); res.json({ message: 'Booking cancelled' }); } catch(error) { await db.exec('ROLLBACK'); res.status(error.status || 500).json({error:error.message || 'Unable to cancel booking'}); } });
  return app;
}

module.exports = { createApp };

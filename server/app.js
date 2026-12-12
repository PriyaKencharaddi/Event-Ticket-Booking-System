const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { openDatabase } = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'development-only-change-me';
const future = value => new Date(value).getTime() > Date.now();
const validEvent = body => body && ['eventCode', 'name', 'venue', 'category', 'startsAt', 'ticketPrice', 'seatsAvailable'].every(key => body[key] !== undefined);

function tokenFor(user) { return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: '8h' }); }

function presentEvent(row) {
  return row && { id: row.id, eventCode: row.event_code, name: row.name, venue: row.venue, category: row.category, startsAt: row.starts_at, ticketPrice: row.ticket_price, seatsAvailable: row.seats_available };
}

async function createApp({ database } = {}) {
  const db = database || await openDatabase();
  const app = express();
  app.use(cors());
  app.use(express.json());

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
    if (!name || !email || !password || password.length < 8) return res.status(400).json({ error: 'Name, email, and an 8-character password are required' });
    try {
      const result = await db.run('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)', name.trim(), email.toLowerCase(), await bcrypt.hash(password, 12));
      const user = await db.get('SELECT id, name, email, role FROM users WHERE id = ?', result.lastID);
      res.status(201).json({ user, token: tokenFor(user) });
    } catch (error) { res.status(error.message.includes('UNIQUE') ? 409 : 500).json({ error: error.message.includes('UNIQUE') ? 'An account with that email already exists' : 'Unable to register' }); }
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
    const { name, venue, category, from, to, minPrice, maxPrice } = req.query;
    const where = ['starts_at > ?']; const values = [new Date().toISOString()];
    for (const [column, value] of [['name', name], ['venue', venue], ['category', category]]) if (value) { where.push(`LOWER(${column}) LIKE ?`); values.push(`%${value.toLowerCase()}%`); }
    if (from) { where.push('starts_at >= ?'); values.push(from); } if (to) { where.push('starts_at <= ?'); values.push(to); }
    if (minPrice !== undefined) { where.push('ticket_price >= ?'); values.push(Number(minPrice)); } if (maxPrice !== undefined) { where.push('ticket_price <= ?'); values.push(Number(maxPrice)); }
    res.json((await db.all(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY starts_at`, values)).map(presentEvent));
  });
  app.post('/api/events', authenticate, adminOnly, async (req, res) => {
    const b = req.body;
    if (!validEvent(b) || !future(b.startsAt) || !Number.isInteger(b.seatsAvailable) || b.seatsAvailable < 0 || !Number.isInteger(b.ticketPrice) || b.ticketPrice < 0) return res.status(400).json({ error: 'Provide a future event with valid non-negative integer price and seats' });
    try { const result = await db.run('INSERT INTO events (event_code,name,venue,category,starts_at,ticket_price,seats_available) VALUES (?,?,?,?,?,?,?)', b.eventCode, b.name, b.venue, b.category, b.startsAt, b.ticketPrice, b.seatsAvailable); res.status(201).json(presentEvent(await db.get('SELECT * FROM events WHERE id = ?', result.lastID))); }
    catch (error) { res.status(error.message.includes('UNIQUE') ? 409 : 500).json({ error: error.message.includes('UNIQUE') ? 'Event code must be unique' : 'Unable to create event' }); }
  });
  app.put('/api/events/:id', authenticate, adminOnly, async (req, res) => {
    const current = await db.get('SELECT * FROM events WHERE id = ?', req.params.id); if (!current) return res.status(404).json({ error: 'Event not found' });
    const b = { eventCode: req.body.eventCode ?? current.event_code, name: req.body.name ?? current.name, venue: req.body.venue ?? current.venue, category: req.body.category ?? current.category, startsAt: req.body.startsAt ?? current.starts_at, ticketPrice: req.body.ticketPrice ?? current.ticket_price, seatsAvailable: req.body.seatsAvailable ?? current.seats_available };
    if (!future(b.startsAt) || !Number.isInteger(b.seatsAvailable) || b.seatsAvailable < 0 || !Number.isInteger(b.ticketPrice) || b.ticketPrice < 0) return res.status(400).json({ error: 'Invalid event details' });
    try { await db.run('UPDATE events SET event_code=?,name=?,venue=?,category=?,starts_at=?,ticket_price=?,seats_available=? WHERE id=?', b.eventCode,b.name,b.venue,b.category,b.startsAt,b.ticketPrice,b.seatsAvailable,req.params.id); res.json(presentEvent(await db.get('SELECT * FROM events WHERE id = ?', req.params.id))); }
    catch (error) { res.status(error.message.includes('UNIQUE') ? 409 : 500).json({ error: error.message.includes('UNIQUE') ? 'Event code must be unique' : 'Unable to update event' }); }
  });
  app.delete('/api/events/:id', authenticate, adminOnly, async (req, res) => { const result = await db.run('DELETE FROM events WHERE id = ?', req.params.id); result.changes ? res.status(204).end() : res.status(404).json({ error: 'Event not found' }); });
  app.post('/api/events/:id/add-seats', authenticate, adminOnly, async (req, res) => { const seats = req.body.seats; if (!Number.isInteger(seats) || seats < 1) return res.status(400).json({ error: 'Seats must be a positive whole number' }); const result = await db.run('UPDATE events SET seats_available = seats_available + ? WHERE id = ?', seats, req.params.id); result.changes ? res.json(presentEvent(await db.get('SELECT * FROM events WHERE id = ?', req.params.id))) : res.status(404).json({ error: 'Event not found' }); });
  app.post('/api/events/:id/book', authenticate, async (req, res) => {
    const tickets = req.body.tickets; if (!Number.isInteger(tickets) || tickets < 1) return res.status(400).json({ error: 'Tickets must be a positive whole number' });
    await db.exec('BEGIN IMMEDIATE');
    try { const event = await db.get('SELECT * FROM events WHERE id = ?', req.params.id); if (!event) throw Object.assign(new Error('Event not found'), { status: 404 }); if (!future(event.starts_at)) throw Object.assign(new Error('Past events cannot be booked'), { status: 400 }); if (tickets > event.seats_available) throw Object.assign(new Error('Not enough seats available'), { status: 400 }); const result = await db.run('INSERT INTO bookings (user_id,event_id,tickets,total_price) VALUES (?,?,?,?)', req.user.id,event.id,tickets,event.ticket_price*tickets); await db.run('UPDATE events SET seats_available = seats_available - ? WHERE id = ?',tickets,event.id); await db.exec('COMMIT'); res.status(201).json(await db.get('SELECT * FROM bookings WHERE id = ?', result.lastID)); }
    catch (error) { await db.exec('ROLLBACK'); res.status(error.status || 500).json({ error: error.message || 'Unable to book event' }); }
  });
  app.get('/api/bookings/me', authenticate, async (req, res) => res.json(await db.all(`SELECT b.id,b.tickets,b.total_price AS totalPrice,b.booked_at AS bookedAt,b.status,e.name AS eventName,e.starts_at AS startsAt FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.user_id=? ORDER BY b.booked_at DESC`, req.user.id)));
  app.post('/api/bookings/:id/cancel', authenticate, async (req, res) => { await db.exec('BEGIN IMMEDIATE'); try { const booking = await db.get('SELECT b.*,e.starts_at FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.id=? AND b.user_id=?',req.params.id,req.user.id); if (!booking) throw Object.assign(new Error('Booking not found'),{status:404}); if (booking.status === 'CANCELLED') throw Object.assign(new Error('Booking has already been cancelled'),{status:400}); if (!future(booking.starts_at)) throw Object.assign(new Error('Bookings cannot be cancelled after an event starts'),{status:400}); await db.run("UPDATE bookings SET status='CANCELLED', cancelled_at=CURRENT_TIMESTAMP WHERE id=?",booking.id); await db.run('UPDATE events SET seats_available=seats_available+? WHERE id=?',booking.tickets,booking.event_id); await db.exec('COMMIT'); res.json({ message: 'Booking cancelled' }); } catch(error) { await db.exec('ROLLBACK'); res.status(error.status || 500).json({error:error.message || 'Unable to cancel booking'}); } });
  return app;
}

module.exports = { createApp };

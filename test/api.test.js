const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const { createApp } = require('../server/app');
const { openDatabase } = require('../server/db');

async function setup() {
  const db = await openDatabase(':memory:');
  const codes = new Map();
  const app = await createApp({ database: db, sendCode: async (email, code) => codes.set(email, code) });
  const api = request(app); api.codes = codes;
  return { db, api };
}
async function register(api, suffix = 'user') {
  const response = await api.post('/api/auth/register').send({ name: 'Test User', email: `${suffix}@example.com`, password: 'safe-password' });
  assert.equal(response.status, 202);
  const verified = await api.post('/api/auth/verify-email').send({ email: `${suffix}@example.com`, code: api.codes.get(`${suffix}@example.com`) });
  assert.equal(verified.status, 201);
  return verified.body.token;
}
test('registration requires a valid verification code', async () => {
  const { api } = await setup();
  assert.equal((await api.post('/api/auth/register').send({ name: 'Test', email: 'otp@example.com', password: 'safe-password' })).status, 202);
  assert.equal((await api.post('/api/auth/verify-email').send({ email: 'otp@example.com', code: 'not-a-code' })).status, 400);
  assert.equal((await api.post('/api/auth/login').send({ email: 'otp@example.com', password: 'safe-password' })).status, 401);
  assert.equal((await api.post('/api/auth/verify-email').send({ email: 'otp@example.com', code: api.codes.get('otp@example.com') })).status, 201);
  assert.equal((await api.post('/api/auth/verify-email').send({ email: 'otp@example.com', code: api.codes.get('otp@example.com') })).status, 400);
});
async function admin(db, api) {
  const token = await register(api, 'admin');
  await db.run("UPDATE users SET role='ADMIN' WHERE email='admin@example.com'");
  return token;
}
const eventPayload = () => ({ eventCode: 'MUSIC-01', name: 'Summer Sounds', venue: 'Open Air Hall', category: 'concert', startsAt: new Date(Date.now() + 86_400_000).toISOString(), ticketPrice: 500, seatsAvailable: 5 });

test('admins configure per-event seat tiers and customers cannot reserve a seat twice', async () => {
  const { db, api } = await setup();
  const adminToken = await admin(db, api); const buyer = await register(api, 'seatbuyer');
  const created = await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload());
  const path = `/api/events/${created.body.id}`;
  const layout = await api.put(`${path}/seating`).set('Authorization', `Bearer ${adminToken}`).send({ tiers: [{ name: 'VIP', price: 1200, rows: 1, seatsPerRow: 2 }, { name: 'General', price: 500, rows: 1, seatsPerRow: 3 }] });
  assert.equal(layout.status, 200);
  const available = await api.get(`${path}/seating`).set('Authorization', `Bearer ${buyer}`);
  assert.equal(available.body.seats.length, 5);
  const seatId = available.body.seats[0].id;
  const booking = await api.post(`${path}/book`).set('Authorization', `Bearer ${buyer}`).send({ seatIds: [seatId] });
  assert.equal(booking.status, 201); assert.equal(booking.body.total_price, 1200);
  assert.equal((await api.post(`${path}/book`).set('Authorization', `Bearer ${buyer}`).send({ seatIds: [seatId] })).status, 409);
  assert.equal((await api.post(`/api/bookings/${booking.body.id}/cancel`).set('Authorization', `Bearer ${buyer}`)).status, 200);
  assert.equal((await api.post(`${path}/book`).set('Authorization', `Bearer ${buyer}`).send({ seatIds: [seatId] })).status, 201);
});

test('registration rejects duplicate accounts', async () => {
  const { api } = await setup(); await register(api);
  const response = await api.post('/api/auth/register').send({ name: 'Another', email: 'user@example.com', password: 'safe-password' });
  assert.equal(response.status, 409);
});
test('only admins can create events and event codes are unique', async () => {
  const { db, api } = await setup(); const userToken = await register(api); const adminToken = await admin(db, api);
  assert.equal((await api.post('/api/events').set('Authorization', `Bearer ${userToken}`).send(eventPayload())).status, 403);
  assert.equal((await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload())).status, 201);
  assert.equal((await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload())).status, 409);
});
test('a booking decrements seats and cancellation restores them', async () => {
  const { db, api } = await setup(); const adminToken = await admin(db, api); const userToken = await register(api, 'buyer');
  const created = await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload());
  const booked = await api.post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 2 });
  assert.equal(booked.status, 201); assert.equal((await db.get('SELECT seats_available FROM events WHERE id=?', created.body.id)).seats_available, 3);
  assert.equal((await api.post(`/api/bookings/${booked.body.id}/cancel`).set('Authorization', `Bearer ${userToken}`)).status, 200);
  assert.equal((await db.get('SELECT seats_available FROM events WHERE id=?', created.body.id)).seats_available, 5);
  assert.equal((await api.post(`/api/bookings/${booked.body.id}/cancel`).set('Authorization', `Bearer ${userToken}`)).status, 400);
});
test('booking validates ticket quantity and availability', async () => {
  const { db, api } = await setup(); const adminToken = await admin(db, api); const userToken = await register(api, 'buyer');
  const created = await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload());
  assert.equal((await api.post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 0 })).status, 400);
  assert.equal((await api.post(`/api/events/${created.body.id}/book`).set('Authorization', `Bearer ${userToken}`).send({ tickets: 6 })).status, 400);
  assert.equal((await db.get('SELECT seats_available FROM events WHERE id=?', created.body.id)).seats_available, 5);
});

test('admins can update, add seats to, and delete events', async () => {
  const { db, api } = await setup(); const adminToken = await admin(db, api);
  const created = await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload());
  const updated = await api.put(`/api/events/${created.body.id}`).set('Authorization', `Bearer ${adminToken}`).send({ name: 'Updated sounds', seatsAvailable: 8 });
  assert.equal(updated.status, 200); assert.equal(updated.body.name, 'Updated sounds'); assert.equal(updated.body.seatsAvailable, 8);
  const expanded = await api.post(`/api/events/${created.body.id}/add-seats`).set('Authorization', `Bearer ${adminToken}`).send({ seats: 2 });
  assert.equal(expanded.status, 200); assert.equal(expanded.body.seatsAvailable, 10);
  assert.equal((await api.delete(`/api/events/${created.body.id}`).set('Authorization', `Bearer ${adminToken}`)).status, 204);
});

test('event search filters by name, venue, category, and price', async () => {
  const { db, api } = await setup(); const adminToken = await admin(db, api); const userToken = await register(api, 'searcher');
  await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload());
  await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send({ ...eventPayload(), eventCode: 'TALK-01', name: 'Design Talk', venue: 'Library', category: 'conference', ticketPrice: 100 });
  const response = await api.get('/api/events/search?venue=library&category=conference&maxPrice=150').set('Authorization', `Bearer ${userToken}`);
  assert.equal(response.status, 200); assert.equal(response.body.length, 1); assert.equal(response.body[0].eventCode, 'TALK-01');
});

test('date-only search includes events through the end of the selected UTC day', async () => {
  const { db, api } = await setup(); const token = await admin(db, api);
  const day = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
  const event = { ...eventPayload(), startsAt: `${day}T18:00:00.000Z` };
  assert.equal((await api.post('/api/events').set('Authorization', `Bearer ${token}`).send(event)).status, 201);
  const result = await api.get('/api/events/search').query({ from: day, to: day }).set('Authorization', `Bearer ${token}`);
  assert.equal(result.status, 200);
  assert.equal(result.body.length, 1);
  assert.equal(result.body[0].eventCode, event.eventCode);
});

test('only the booking owner can cancel, and not after the event starts', async () => {
  const { db, api } = await setup();
  const adminToken = await admin(db, api);
  const ownerToken = await register(api, 'owner');
  const otherToken = await register(api, 'other');
  const event = await api.post('/api/events').set('Authorization', `Bearer ${adminToken}`).send(eventPayload());
  const booking = await api.post(`/api/events/${event.body.id}/book`).set('Authorization', `Bearer ${ownerToken}`).send({ tickets: 2 });
  assert.equal((await api.post(`/api/bookings/${booking.body.id}/cancel`).set('Authorization', `Bearer ${otherToken}`)).status, 404);
  assert.equal((await db.get('SELECT seats_available FROM events WHERE id=?', event.body.id)).seats_available, 3);
  await db.run('UPDATE events SET starts_at=? WHERE id=?', new Date(Date.now() - 60000).toISOString(), event.body.id);
  assert.equal((await api.post(`/api/bookings/${booking.body.id}/cancel`).set('Authorization', `Bearer ${ownerToken}`)).status, 400);
  assert.equal((await db.get('SELECT seats_available FROM events WHERE id=?', event.body.id)).seats_available, 3);
  assert.equal((await api.post(`/api/events/${event.body.id}/book`).set('Authorization', `Bearer ${ownerToken}`).send({ tickets: 1 })).status, 400);
});

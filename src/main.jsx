import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:8000';
async function call(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(API + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

function App() {
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('ticket-session') || 'null'));
  const [mode, setMode] = useState('login'); const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [events, setEvents] = useState([]); const [bookings, setBookings] = useState([]); const [query, setQuery] = useState(''); const [notice, setNotice] = useState('');
  const token = session?.token;
  const load = async () => { if (!token) return; try { setEvents(await call(`/api/events${query ? `/search?name=${encodeURIComponent(query)}` : ''}`, { token })); setBookings(await call('/api/bookings/me', { token })); } catch (e) { setNotice(e.message); } };
  useEffect(() => { load(); }, [token]);
  async function authenticate(e) { e.preventDefault(); try { const data = await call(`/api/auth/${mode}`, { method: 'POST', body: mode === 'register' ? form : { email: form.email, password: form.password } }); localStorage.setItem('ticket-session', JSON.stringify(data)); setSession(data); setNotice(`Welcome, ${data.user.name}.`); } catch (err) { setNotice(err.message); } }
  async function book(event) { const tickets = Number(prompt(`How many tickets for ${event.name}?`)); if (!tickets) return; try { await call(`/api/events/${event.id}/book`, { token, method: 'POST', body: { tickets } }); setNotice('Booking confirmed.'); load(); } catch (e) { setNotice(e.message); } }
  async function cancel(id) { try { await call(`/api/bookings/${id}/cancel`, { token, method: 'POST' }); setNotice('Booking cancelled and seats restored.'); load(); } catch (e) { setNotice(e.message); } }
  if (!session) return <main className="auth"><section><p className="eyebrow">TICKETS, SIMPLIFIED</p><h1>Find your next great event.</h1><p>Concerts, talks, sport and more - in one thoughtful place.</p></section><form onSubmit={authenticate}><h2>{mode === 'login' ? 'Welcome back' : 'Create account'}</h2>{mode === 'register' && <input placeholder="Your name" required onChange={e => setForm({...form, name:e.target.value})}/>}<input type="email" placeholder="Email address" required onChange={e => setForm({...form,email:e.target.value})}/><input type="password" placeholder="Password (8+ characters)" minLength="8" required onChange={e => setForm({...form,password:e.target.value})}/><button>{mode === 'login' ? 'Log in' : 'Register'}</button><button className="link" type="button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Need an account?' : 'Already have an account?'}</button>{notice && <p className="notice">{notice}</p>}</form></main>;
  return <main><header><div><p className="eyebrow">EVENTLY</p><h1>Explore upcoming events</h1></div><button className="quiet" onClick={() => { localStorage.removeItem('ticket-session'); setSession(null); }}>Log out</button></header><div className="toolbar"><input value={query} placeholder="Search events by name" onChange={e => setQuery(e.target.value)} /><button onClick={load}>Search</button></div>{notice && <p className="notice">{notice}</p>}<section className="cards">{events.map(event => <article key={event.id}><span>{event.category}</span><h2>{event.name}</h2><p>{new Date(event.startsAt).toLocaleString()}</p><p>{event.venue}</p><footer><strong>₹{event.ticketPrice}</strong><small>{event.seatsAvailable} seats left</small><button disabled={!event.seatsAvailable} onClick={() => book(event)}>{event.seatsAvailable ? 'Book' : 'Sold out'}</button></footer></article>)}{!events.length && <p>No upcoming events match your search.</p>}</section><section className="bookings"><h2>My bookings</h2>{bookings.map(b => <div className="booking" key={b.id}><div><strong>{b.eventName}</strong><p>{b.tickets} ticket(s) · ₹{b.totalPrice} · {b.status}</p></div>{b.status === 'CONFIRMED' && new Date(b.startsAt) > new Date() && <button className="quiet" onClick={() => cancel(b.id)}>Cancel</button>}</div>)}{!bookings.length && <p>No bookings yet.</p>}</section></main>;
}
createRoot(document.getElementById('root')).render(<App />);

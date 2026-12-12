import React, { lazy, Suspense, useEffect, useState } from 'react';
import './seating.css';

const Venue3D = lazy(() => import('./Venue3D'));
const colors = ['#e89984', '#7fb29a', '#9db8cc', '#bba3bb', '#c8b284'];

export default function Seating({ event, token, admin, studio, events = [], onChooseEvent, onQuantityBooking, onClose, onBooked, onChanged }) {
  const [layout, setLayout] = useState({ tiers: [], seats: [] });
  const [tiers, setTiers] = useState([{ name: 'VIP', price: '', rows: 1, seatsPerRow: 4 }]);
  const [selected, setSelected] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const api = import.meta.env.VITE_API_URL || 'http://localhost:8000';
  const request = async (path, method = 'GET', body) => {
    const response = await fetch(api + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('The backend did not return seating data. Restart the project backend and try again.');
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
  };
  const load = async () => { setLoading(true); try { const result = await request(`/api/events/${event.id}/seating`); setLayout(result); setError(''); } catch (e) { setError(e.message); throw e; } finally { setLoading(false); } };
  useEffect(() => { load().catch(() => {}); }, [event.id]);
  const update = (index, field, value) => setTiers(tiers.map((tier, i) => i === index ? { ...tier, [field]: value } : tier));
  async function save(e) {
    e.preventDefault();
    try { await request(`/api/events/${event.id}/seating`, 'PUT', { tiers: tiers.map(t => ({ ...t, price: Number(t.price), rows: Number(t.rows), seatsPerRow: Number(t.seatsPerRow) })) }); await load(); onChanged(); setError('Seating saved.'); }
    catch (e) { setError(e.message); }
  }
  async function book() {
    try { const result = await request(`/api/events/${event.id}/book`, 'POST', { seatIds: selected }); await load(); setSelected([]); onBooked(result); }
    catch (e) { setError(e.message); await load().catch(() => {}); setSelected([]); }
  }
  const toggleSeat = id => setSelected(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  const chosen = layout.seats.filter(s => selected.includes(s.id));
  const total = chosen.reduce((sum, seat) => sum + (layout.tiers.find(t => t.id === seat.tierId)?.price || 0), 0);
  const date = new Date(event.startsAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const content = <section className={`seating-panel ${studio ? 'studio-panel' : ''}`} onMouseDown={e => e.stopPropagation()}>
    {!studio && <button className="modal-close" onClick={onClose} aria-label="Close">×</button>}
    {admin && <><h2>Configure seating</h2><p>{event.name} · {event.venue}</p><form onSubmit={save}><p>Define rows and seats per row for each tier. Existing bookings prevent layout replacement.</p>{tiers.map((t, i) => <div className="tier-form" key={i}><label>Tier name<input required value={t.name} onChange={e => update(i, 'name', e.target.value)} /></label><label>Price ₹<input type="number" min="0" required value={t.price} onChange={e => update(i, 'price', e.target.value)} /></label><label>Rows<input type="number" min="1" max="50" required value={t.rows} onChange={e => update(i, 'rows', e.target.value)} /></label><label>Seats per row<input type="number" min="1" max="100" required value={t.seatsPerRow} onChange={e => update(i, 'seatsPerRow', e.target.value)} /></label><button type="button" onClick={() => setTiers(tiers.filter((_, j) => j !== i))} disabled={tiers.length === 1}>Remove</button></div>)}<button type="button" onClick={() => setTiers([...tiers, { name: '', price: '', rows: 1, seatsPerRow: 4 }])}>Add tier</button> <button className="primary-button">Save layout</button></form></>}
    {error && <p role="status" className="studio-error">{error}</p>}
    <div className="studio-workspace"><div className="studio-stage">
      {studio && <div className="studio-event-picker"><label htmlFor="studio-event">Explore a venue</label><select id="studio-event" value={event.id} onChange={e => onChooseEvent(events.find(item => item.id === Number(e.target.value)))}>{events.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>}
      {loading ? <div className="studio-empty"><strong>Loading seating…</strong></div> : error && !layout.tiers.length ? <div className="studio-empty"><strong>Seating could not be loaded</strong><p>Check the backend connection, then try again.</p><button type="button" onClick={() => load().catch(() => {})}>Try again</button></div> : layout.seats.length > 0 ? <Suspense fallback={<p>Loading 3D venue…</p>}><Venue3D layout={layout} selected={selected} onSelect={toggleSeat} admin={admin} /></Suspense> : <div className="studio-empty"><strong>No 3D seating layout yet</strong><p>{admin ? 'Save a layout above to preview this venue.' : 'This event uses general admission. You can still book tickets.'}</p></div>}
      <details className="studio-seat-list" open={admin || undefined}><summary>Seat list · accessible selection</summary><div className="seat-stage">STAGE</div><div className="seat-map">{layout.tiers.map(t => <div key={t.id}><h3>{t.name} · ₹{t.price}</h3><div className="seat-grid">{layout.seats.filter(s => s.tierId === t.id).map(s => <button key={s.id} type="button" className={`seat ${selected.includes(s.id) ? 'selected' : ''}`} disabled={admin || Boolean(s.reserved)} aria-label={`${s.label}, ${s.reserved ? 'reserved' : 'available'}, ₹${t.price}`} title={s.label} onClick={() => toggleSeat(s.id)}>{s.label.split('-').slice(-2).join('-')}</button>)}</div></div>)}</div>{!layout.tiers.length && <p>No assigned seating configured for this event.</p>}</details>
    </div><aside className="studio-sidebar"><div className="studio-event-heading"><span className="studio-category">{event.category}</span><small>{event.eventCode}</small></div><h2>{event.name}</h2><p>Choose your seats and experience the venue in 3D.</p><div className="studio-meta"><div>⌖ &nbsp; {event.venue}</div><div>◷ &nbsp; {date}</div><div className="studio-meta-bottom"><span>Remaining capacity</span><strong>{event.seatsAvailable} seats</strong></div></div>
      <h3 className="studio-label">SELECT ARENA TIER</h3><div className="studio-tier-list">{layout.tiers.map((tier, index) => <div className="studio-tier" key={tier.id}><span className="studio-dot" style={{ background: colors[index % colors.length] }} /><span><strong>{tier.name}</strong><small>{layout.seats.filter(s => s.tierId === tier.id && !s.reserved).length} available</small></span><b>₹{tier.price}</b></div>)}{!layout.tiers.length && <p>General admission · ₹{event.ticketPrice}</p>}</div>
      {!admin && layout.tiers.length > 0 && <><div className="studio-selected-heading"><h3 className="studio-label">YOUR SEATS</h3><button type="button" onClick={() => setSelected([])}>Clear selection</button></div><div className="studio-selected">{chosen.length ? chosen.map(seat => <button key={seat.id} type="button" onClick={() => toggleSeat(seat.id)} aria-label={`Remove ${seat.label}`}>{seat.label} ×</button>) : <span>Select seats in the venue or seat list</span>}</div><div className="studio-summary"><div><span>{selected.length} ticket{selected.length === 1 ? '' : 's'}</span><strong>₹{total}</strong></div><div><span>Booking & convenience fee</span><strong>₹0</strong></div><div className="studio-total"><span>Total amount</span><strong>₹{total}</strong></div></div><button className="primary-button studio-confirm" disabled={!selected.length} onClick={book}>Confirm booking · ₹{total}</button></>}
      {!admin && !loading && !error && !layout.tiers.length && studio && <button className="primary-button studio-confirm" disabled={!event.seatsAvailable} onClick={() => onQuantityBooking(event)}>Book tickets · ₹{event.ticketPrice}</button>}
    </aside></div>
  </section>;
  return studio ? content : <div className="modal-backdrop" onMouseDown={onClose}>{content}</div>;
}

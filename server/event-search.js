const endOfDateIfDateOnly = value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:59.999Z` : value;

function buildEventSearch(filters, now = new Date()) {
  const { name, venue, category, from, to, minPrice, maxPrice } = filters;
  const where = ['starts_at > ?'];
  const values = [now.toISOString()];

  for (const [column, value] of [['name', name], ['venue', venue], ['category', category]]) {
    if (value) {
      where.push(`LOWER(${column}) LIKE ?`);
      values.push(`%${value.toLowerCase()}%`);
    }
  }
  if (from) { where.push('starts_at >= ?'); values.push(from); }
  if (to) { where.push('starts_at <= ?'); values.push(endOfDateIfDateOnly(to)); }
  if (minPrice !== undefined) { where.push('ticket_price >= ?'); values.push(Number(minPrice)); }
  if (maxPrice !== undefined) { where.push('ticket_price <= ?'); values.push(Number(maxPrice)); }

  return { sql: `SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY starts_at`, values };
}

module.exports = { buildEventSearch };

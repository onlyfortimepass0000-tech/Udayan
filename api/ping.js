// Daily keep-alive (see vercel.json crons): a tiny read keeps the free Supabase project from pausing.
const API = process.env.UDAYAN_API_URL || 'https://vkagsqzevqqqbfbdsfsf.supabase.co/rest/v1';
// Public anon key (safe to expose — the database only answers through the udayan_* functions).
const KEY = process.env.UDAYAN_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZrYWdzcXpldnFxcWJmYmRzZnNmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkwNjA5MjIsImV4cCI6MjA4NDYzNjkyMn0.3uN8YKalvkqy7BYrczvbmYsIWPjJxw17GVjNvUfvmqE';

module.exports = async (req, res) => {
  try {
    const r = await fetch(`${API}/rpc/udayan_ping`, {
      method: 'POST',
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const db = await r.json().catch(() => null);
    res.status(r.ok ? 200 : 502).json({ ok: r.ok, db });
  } catch (e) {
    res.status(502).json({ ok: false });
  }
};

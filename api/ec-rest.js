// Proxy PostgREST com a service_role — a chave fica só na variável de ambiente da Vercel (EC_SB_SECRET), nunca no bundle.
// Uso: /api/ec-rest?p=activations?select=*  (path do PostgREST codificado em `p`)
const SB = process.env.EC_SB_URL || 'https://krgqkkafdbnlfutpqmcu.supabase.co';
const KEY = process.env.EC_SB_SECRET;

module.exports = async (req, res) => {
  if (!KEY) return res.status(500).json({ message: 'EC_SB_SECRET não configurada na Vercel' });
  const sub = req.query && req.query.p;
  if (!sub) return res.status(400).json({ message: 'parâmetro p ausente' });

  const r = await fetch(SB + '/rest/v1/' + sub, {
    method: ['GET', 'POST', 'PATCH', 'DELETE'].includes(req.method) ? req.method : 'GET',
    headers: {
      apikey: KEY,
      Authorization: 'Bearer ' + KEY,
      'Content-Type': 'application/json',
      ...(req.headers['prefer'] ? { Prefer: req.headers['prefer'] } : {}),
    },
    body: req.method === 'GET' ? undefined : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {})),
  });

  const text = await r.text();
  res.status(r.status);
  res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json');
  res.end(text);
};

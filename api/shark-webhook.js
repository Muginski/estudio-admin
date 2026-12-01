// Webhook da Shark: valida HMAC, gera 1 código único EC-XXXXXX em `activations`.
// Idempotente por ID de pagamento — webhook repetido (retry) NÃO duplica código.
// Padrão igual ao ec-rest.js: mesmo fetch pro PostgREST, mesmas envs (EC_SB_SECRET só na Vercel).
const crypto = require('crypto');
const SB  = process.env.EC_SB_URL || 'https://krgqkkafdbnlfutpqmcu.supabase.co';
const KEY = process.env.EC_SB_SECRET;              // service_role, só no servidor
const WHS = process.env.SHARK_WEBHOOK_SECRET;      // segredo HMAC da Shark

// código DERIVADO do ID do pagamento → mesmo pagamento sempre gera o mesmo código (idempotência)
function codigoDoPagamento(payId) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  // sem caracteres confusos (I, O, 0, 1)
  const h = crypto.createHash('sha256').update(String(payId)).digest('hex');
  let s = '';
  for (let i = 0; i < 6; i++) s += abc[h.charCodeAt(i) % abc.length];
  return 'EC-' + s;
}
function assinaturaOk(raw, sig) {
  if (!WHS || !sig) return false;
  const calc = crypto.createHmac('sha256', WHS).update(raw).digest('hex');
  const alvo = String(sig).replace(/^sha256=/i, '');   // aceita hex c/ou sem prefixo
  try { return crypto.timingSafeEqual(Buffer.from(calc), Buffer.from(alvo)); } catch { return false; }
}
function extrair(obj, chaves) { for (const c of chaves) { const v = obj?.[c]; if (v) return v; } return null; }

module.exports = async (req, res) => {
  if (!KEY) return res.status(500).json({ message: 'EC_SB_SECRET não configurada' });

  const raw  = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
  const body = typeof req.body === 'string' ? JSON.parse(raw) : (req.body || {});
  const d    = body.data || body;                       // alguns gateways embrulham em data
  const sig  = req.headers['x-shark-signature'] || req.headers['x-signature'] || '';
  // Obs.: se a Shark assinar os bytes exatos do corpo (e o parse do Next re-serializar diferente),
  // a validação pode falhar à toa. Se isso acontecer no teste ponta-a-ponta, o remendo é ler o
  // raw body via api resolver (config.rawBody) — conferir o formato exato no primeiro payload real.

  if (!assinaturaOk(raw, sig)) return res.status(401).json({ message: 'assinatura inválida' });

  // só pagamento APROVADO gera código
  const tipo   = String(extrair(body, ['type','event']) || extrair(d, ['type','event']) || '');
  const status = String(extrair(d, ['status']) || extrair(body, ['status']) || '').toLowerCase();
  const pago   = /approved|paid|success|conclu/i.test(tipo + ' ' + status);
  if (!pago) return res.status(200).json({ ok: true, ignorado: true });

  const payId = extrair(d, ['id','payment_id']) || extrair(body, ['id','payment_id']);
  if (!payId) return res.status(400).json({ message: 'payment id ausente' });

  const H = { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' };
  const codigo = codigoDoPagamento(payId);

  // idempotência: se já existe, responde 200 e para (retry não duplica)
  const ja = await fetch(SB + '/rest/v1/activations?codigo=eq.' + codigo, { headers: H }).then((r) => r.json());
  if (Array.isArray(ja) && ja.length) return res.status(200).json({ ok: true, jaExiste: true, codigo });

  const until = new Date(Date.now() + 30 * 864e5).toISOString(); // 30 dias
  const r = await fetch(SB + '/rest/v1/activations', {
    method: 'POST', headers: H,
    body: JSON.stringify({ codigo, days: 30, until }),          // device_id fica nulo: quem ativar define
  });
  if (!r.ok) { const t = await r.text(); return res.status(502).json({ message: 'falha ao criar código', detalhe: t.slice(0, 200) }); }
  console.log('[shark] código', codigo, 'gerado p/ pagamento', payId);
  return res.status(200).json({ ok: true, codigo });
};

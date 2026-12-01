# GUIA — Gateway Shark (Pix) pro Estúdio de Criativos

> **Versão anonima­dizada.** Os valores entre `<colchetes>` são seus e ficam fora do documento:
> troque pelo conteúdo real do seu painel antes de usar/compartilhar. Nada de chave ou senha em claro aqui.

---

## 1. O que estamos fazendo (visão geral)

Trocar o "Pix copia-e-cola manual + comprovante no WhatsApp" por um **checkout Pix automático da Shark**. Fluxo final:

```
comprador → tela Pro do app → abre Checkout Shark (Pix)
   → comprador paga → Shark dispara WEBHOOK (assinado HMAC) no admin
   → webhook valida assinatura, gera 1 código único EC-XXXXXX (idempotente por pagamento)
   → código grava em Supabase `activations` e aparece na aba de Códigos do admin
   → comprador ativa o código na tela Pro do app → Pro ligado por 30 dias
```

**Números da taxa:** 4% + R$ 0,50 por venda aprovada, sem mensalidade. Na venda de R$ 29,99 você recebe ~R$ 28,29. Sem custo fixo.

---

## 2. Peças envolvidas

| Peça | Onde | Papel |
|---|---|---|
| App (comprador) | `estudio-criativos.vercel.app` | Tela Pro (`src/tools/pro.js`, `src/lib/plan.js`) abre o checkout e ativa o código |
| Admin / servidor | projeto Vercel `estudio-admin` | Novo endpoint `/api/shark-webhook` + proxy existente `/api/ec-rest` |
| Banco | Supabase | Tabela `activations(codigo, device_id, days, used_at, until)` + RPC `activate({codigo, p_device})`. Chave secret **só no servidor** (`EC_SB_SECRET`) |
| Gateway | Shark Checkout | Produto "Ferramenta Criativa" R$ 29,99 + chaves de API + webhook |

Princípio de ouro: **toda segredos ficam só no servidor (env da Vercel)**, nunca no bundle do app.

---

## 3. Passo A — No painel da Shark (o que VOCÊ faz, ~5 min)

1. **Login** em `sharkautomacoes.com` com `<SEU_EMAIL_SHARK>` / `<SENHA_SHARK>`
   (ou **"Continuar com Google"** — se a conta foi criada assim, é por aí que se entra).
2. **Produto** (já criado): "Ferramenta Criativa", valor **R$ 29,99**, tipo único/avulso. Fica em
   **Rascunho** até completar descrição (mín. 100 chars) e categoria → depois publicar.
3. **Localizar a chave de API + segredo de webhook** — o painel NÃO tem essa seção por padrão
   (mapeado completo em 2026-11-30). Confira nestes lugares, nesta ordem:
   - **Configurações** → todas as abas (Perfil / Endereço / Segurança / Cobrança / Preferências)
   - **Gateways** → abrir o gateway ativo (Shark Wallet)
   - **Checkouts** → "Checkout A" → abas Componentes / Linhas / Camadas / Checkout / Ajustes
   - Menu **"Mais"** na lateral; e login pelo botão **"SharkBot"** (via Telegram)
   Se achar página com "API", "Webhooks" ou "Integrações": copiar `<SHARK_API_KEY>`,
   `<SHARK_WEBHOOK_SECRET>` e o ID do produto (`a2d1adf5-…`).
   Se não achar em lugar nenhum, perguntar ao suporte (chat no site ou sac@sharkbotbr.com):
   > "Oi! Ativei o Pix da minha conta. Onde configuro o webhook outbound (evento pagamento aprovado)
   > e onde copio a chave de API e o segredo de assinatura HMAC? Procurei em configurações,
   > gateways e editor de checkout e não encontrei."

4. **Configurar o webhook**:
   - **URL:** `https://estudio-admin-gamma.vercel.app/api/shark-webhook`
   - **Evento:** venda/pagamento **aprovado** (ex.: `payment.approved`)
   - Salvar. Anotar o segredo do item 3.

> Dica: anote o formato exato do cabeçalho de assinatura e dos campos do corpo que a Shark envia
> (nome do header tipo `x-shark-signature`, campo do ID do pagamento). O código da seção 5 já
> lê vários nomes comuns — ajuste esses dois pontos à sua doc se divergir.

---

## 4. Passo B — Variáveis de ambiente (Vercel · projeto admin)

No painel do Vercel, projeto do **admin**, aba Environment Variables, adicionar:

| Variável | Valor |
|---|---|
| `SHARK_API_KEY` | `<SHARK_API_KEY>` |
| `SHARK_WEBHOOK_SECRET` | `<SHARK_WEBHOOK_SECRET>` |
| `EC_SB_SECRET` | `<SB_SECRET>` *(já existe hoje — a service_role do Supabase)* |
| `EC_SB_URL` | `<SB_URL>` *(opcional, já tem default no código)* |

Nenhuma dessas vai pro frontend. `deploy` do admin aplica tudo.

---

## 5. Passo C — Código do webhook (arquivo novo `estudio-admin/api/shark-webhook.js`)

Colar **antes** do deploy, depois seguir p/ Passo B. Segue o mesmo padrão do `ec-rest.js`
(mesmo fetch pro PostgREST, mesmas envs):

```js
// Webhook da Shark: valida HMAC, gera 1 código único EC-XXXXXX em `activations`.
// Idempotente por ID de pagamento — webhook repetido (retry) NÃO duplica código.
const crypto = require('crypto');
const SB  = process.env.EC_SB_URL || '<SB_URL>';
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
```

**Por que derivar o código do ID do pagamento?** Mesma venda → mesmo `EC-XXXXXX` → o `INSERT` vira
consulta e o retry da Shark (que ela garante) nunca cria código duplicado. Sem mudar schema.

---

## 6. Passo D — App: botão do Pro abre o checkout

Na tela Pro (`src/tools/pro.js`), trocar o bloco "copia-e-cola manual" por abrir a **URL de checkout da Shark**
(para esse produto). Duas formas:
- **Linha simples:** link direto do checkout que a Shark gera pro produto (mais fácil).
- **Via API:** `POST` na API da Shark com `SHARK_API_KEY` pra criar o pagamento na hora e receber a
  instrução Pix dinâmica. *(só faz sentido se quiser Pix "copia-e-cola" gerado por chamada, não QR estático.)*

Depois de pagar, a tela mostra "aguardando confirmação" — o código já nasce no backend pelo webhook
(não depende do app ficar aberto). O comprador só cola o `EC-XXXXXX` quando aparecer no e-mail/admin.

---

## 7. Teste ponta-a-ponta (checklist)

- [ ] Fazer uma **venda de teste** (se houver modo teste de Pix) de R$ 29,99
- [ ] Ver log do admin: `[shark] código EC-XXXXXX gerado p/ pagamento ...`
- [ ] Abrir **aba de Códigos** do admin → código apareceu
- [ ] Ativar o código na tela Pro do **app** → Pro ligado, chip muda p/ PRO
- [ ] **Disparar o webhook 2×** (retry) → confirma que **não duplicou** (idempotência)
- [ ] Webhook com **assinatura errada** → responde `401` e não cria código

---

## 8. Segurança (regras inegociáveis)

1. **Validar HMAC ANTES** de qualquer processamento (o trecho `assinaturaOk`).
2. **Idempotência por ID de pagamento** (nunca confiar só na ordem dos eventos).
3. **Segredos só no servidor**: `SHARK_API_KEY` e `SHARK_WEBHOOK_SECRET` via env da Vercel; o app usa só a chave **publishable** do Supabase.
4. Logs estruturados **sem imprimir** as chaves.

---

## 9. Tabela de placeholders (o que preencher)

| Placeholder | Onde obter |
|---|---|
| `<SEU_EMAIL_SHARK>` | sua conta na Shark |
| `<SENHA_SHARK>` | sua conta na Shark (ou login via Google) |
| `<SHARK_API_KEY>` | painel Shark — **seção ainda não localizada** (suporte sabe; ver seção 10) |
| `<SHARK_WEBHOOK_SECRET>` | idem — segredo de assinatura do webhook outbound |
| `<SHARK_PRODUCT_ID>` | painel Shark → Produto criado (se o checkout exigir) |
| `estudio-admin-gamma.vercel.app` | domínio do projeto admin na Vercel |
| `<SB_URL>` / `<SB_SECRET>` | Supabase → Settings → API (URL + service_role) |

---

## 10. Estado agora (2026-11-30)

- **Login resolvido via Google** (sessão salva). **Pix ATIVADO na Shark Wallet**, OPERANDO. Produto
  "Ferramenta Criativa" criado — **R$ 29,99** (`price_cents: 2999`, id `a2d1adf5-…`), status `draft`
  (descrição/categoria vazias), `sales_page_url` já aponta pro app. Checkout "Checkout A" ativo em
  `clubedosegredo.com/0ea05e9b` — MAS **fora do ar no DNS (descoberto 2026-11-30)**: responde **Cloudflare
  Error 1014 “CNAME Cross-User Banned”** (HTTP 403; ray `a62cc6408f8497d0`). A zona `clubedosegredo.com`
  (NS benedict/leah.ns.cloudflare.com; apex com A anycast CF, TTL 300) tem origem em CNAME proxied de
  **outra conta Cloudflare**, o que a política de segurança da CF proíbe → nenhum request chega na borda
  da Shark. Consequência: o botão “Pagar” da tela Pro abre a página de erro da CF em vez do checkout Pix.
  Alternativas no domínio da plataforma: `/p/0ea05e9b` redireciona client-side p/ a
  `sales_page_url` (home do estúdio); slug inventado `/p/zzzz1234` fica parado — redirect é
  configuração por entidade. Obs. da hora do diagnóstico: `sharkautomacoes.com/c359171e` também
  redirecionava; **a partir de 2026-11-30 ~22h ele serve a página real do SharkCheckout**
  (“Ferramenta Criativa · R$ 29,99 · Comprar agora”) — conferido de novo em Chrome headless. **Corretivo é DNS, não
  código**: quem administra a zona precisa do registro exato que a Shark espera (A/AAAA ou CNAME dentro da
  mesma conta / Custom Hostname na conta deles). **ATUALIZADO 2026-11-30 ~23h:** o pagamento já não
  depende mais desse domínio — o botão usa o checkout direto em `pay.sharkautomacoes.com/03a3b37c`
  (ver item abaixo); corrigir o DNS ficou como ajuste opcional de marca. Evidência: `estudio-criativos/.obs/shark-cda-0ea05e9b.png`
  + `shark-plat-0ea05e9b.png`.
- **Bloqueio atual = localizar chaves de API + segredo de webhook.** Mapeamento completo do painel
  logado: NÃO existe seção "Configurações → API / Integração" (item 3 do Passo A era hipótese).
  Percorrido sem achado: todas as sub-seções de settings, gateways, produto, builder (abas
  Componentes/Linhas/Camadas/Checkout/Ajustes), menu "Mais", JSON da API interna
  (`/api/checkouts/<id>` → `settings: {}`, `/api/products/<id>` → sem campos secret/webhook),
  rotas dos bundles (só `/dashboard/*`, `/api/wallet|auth|awards`, `/api/admin/impersonate`).
  Sem docs públicas (footer com âncoras mortas); `sharkbot.com.br` bloqueia datacenter IP via
  Cloudflare. FAQ oficial confirma webhooks outbound com retry + HMAC + logs — a feature existe,
  só não aparece no painel mapeado.
- **Próximo passo:** perguntar ao suporte deles (chat 24/7 no site ou sac@sharkbotbr.com):
  "Onde configuro o webhook outbound e copio a chave de API/segredo HMAC da minha conta?"
  Alternativa: login "SharkBot" (via Telegram) pode expor integrações. Com as chaves: Passo B →
  deploy admin → Passo D → checklist da seção 7.
- **Checkout DIRETO no ar (2026-11-30 ~23h, commit `ff10b81`, CONFIRMADO PONTA-A-PONTA):** o botão
  "Pagar" da tela Pro abre **`https://pay.sharkautomacoes.com/03a3b37c`** — tela de pagamento na hora
  (dados pessoais + PIX/cartão/boleto), SEM a página intermediária "Comprar agora" que
  `sharkautomacoes.com/c359171e` e `clubedosegredo.com/0ea05e9b` davam. Fluxo testado de verdade no
  ar (Chrome headless): abrir `estudio-criativos.vercel.app/#pro` → clicar "Pagar R$ 29,99 agora"
  → cair direto em `pay.sharkautomacoes.com/03a3b37c` → preencher dados → "Pagar agora" →
  **QR Pix + copia-e-cola "Expira em ~30min · Aguardando pagamento · Confirmação automática em até
  1 minuto"**. Capturas: `.obs/pay-checkout-pronto.png`, `.obs/pay-pix-gerado.png`,
  `.obs/pro-pagamento-prod.png`. ⚠️ Lição do dia (pegou 2h): **o `.env` DO REPO `estudio-criativos`
  ESTÁ VERSIONADO** — mudar checkout exige alterar o `.env` commitado E o default em `pro.js`
  (Vite faz substituição estática; o esbuild derruba o literal da direita do `||` se o env existe);
  commitar os dois ou a produção não muda. Se um dia quiser de volta o domínio custom: trocar
  `VITE_SHARK_CHECKOUT` + default p/ `clubedosegredo.com/0ea05e9b` SÓ depois do DNS fechar.

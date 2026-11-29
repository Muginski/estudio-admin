# Admin — Estúdio de Criativos

Painel privado (deploy separado: https://estudio-admin-gamma.vercel.app) pra ver uso e emitir códigos Pro.
Login = **conta Supabase** (e-mail + senha) com o e-mail na whitelist `ALLOWED_EMAILS` do painel. Leitura/escrita via chave **service_role** (bypass de RLS) — painel privado em deploy separado (noindex), setup MVP.

## Setup (já feito — não precisa de nada)

- **Usuários** criados via API do GoTrue, já confirmados:
  - `pedromuginski@gmail.com`
  - `wesley.psantos1201@gmail.com`
- **Senhas** entregues por chat (não versionam aqui); trocar quando quiser em Authentication → Users → Edit
- O painel faz login via GoTrue e lê/escreve no PostgREST com a **service_role** — nenhuma tabela/policy extra no banco
- Quem vê o painel = whitelist `ALLOWED_EMAILS` no topo do `<script>` do `index.html` (editar + commit pra adicionar mais alguém)
- Cadastro público de conta Supabase segue liberado, mas sem e-mail na whitelist ninguém vê o painel

### Pronto
Abra https://estudio-admin-gamma.vercel.app e entre com o e-mail/senha que recebeu.

## O que dá pra fazer
- **Stats**: prints hoje (todos os aparelhos), aparelhos ativos, Pros válidos agora
- **Códigos Pro**: criar (formato `AB2X-CD4F`), copiar, ver status/dispositivo/expiração, excluir
- **Uso recente**: últimos registros de prints por aparelho/dia (limite grátis = 5/dia)

## Segurança
- Quem faz login com e-mail **fora** da whitelist entra no painel mas vê o aviso e não atua como admin
- A service_role fica na variável de ambiente `EC_SB_SECRET` da Vercel (servidor, via proxy `/api/ec-rest`) — não vai no bundle; se vazar, rotacione em Supabase → Settings → API → Regenerate e atualize a env var
- Excluir código já usado não derruba o Pro do cliente (a data `until` já está gravada no aparelho dele no momento da ativação)
- Se quiser trocar a senha: Authentication → Users → seu usuário → Edit

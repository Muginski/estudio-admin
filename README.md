# Admin — Estúdio de Criativos

Painel privado (deploy separado: https://estudio-admin-gamma.vercel.app) pra ver uso e emitir códigos Pro.
Login = **sua conta Supabase** (e-mail + senha). Acesso restrito por RLS ao e-mail cadastrado em `public.admins`. A única key no bundle é a publishable (pública por design) — a secret/service_role nunca aparece no site.

## Setup (10 min, 1x)

### 1. Crie o usuário admin no painel Supabase
1. supabase.com → projeto `krgqkkafdbnlfutpqmcu`
2. **Authentication → Users → Add user**
3. E-mail e senha do seu jeito, e **marque "Auto Confirm User"** (senão você precisa confirmar por e-mail)

### 2. Rode este SQL no SQL Editor (1x)
Coloque o seu e-mail em `SEU_EMAIL` na primeira linha:

```sql
-- ===== ADMIN panel — autorização =====
create table if not exists public.admins (email text primary key);
insert into public.admins (email) values ('SEU_EMAIL') on conflict do nothing;

-- checagem de acesso (usada pelo painel)
create or replace function public.admin_ok() returns boolean
language sql security definer set search_path = public stable
as $$ select exists (select 1 from public.admins where email = auth.email()); $$;
grant execute on function public.admin_ok() to authenticated;

-- admin lê uso de prints
create policy admins_select_usage on public.usage for select
  to authenticated
  using (auth.email() in (select email from public.admins));
grant select on public.usage to authenticated;

-- admin gerencia códigos (criar/ler/excluir)
create policy admins_activations on public.activations for all
  to authenticated
  using (auth.email() in (select email from public.admins))
  with check (auth.email() in (select email from public.admins));
grant all on public.activations to authenticated;
```

### Pronto
Abra https://estudio-admin.vercel.app e entre com o e-mail/senha do passo 1.

## O que dá pra fazer
- **Stats**: prints hoje (todos os aparelhos), aparelhos ativos, Pros válidos agora
- **Códigos Pro**: criar (formato `AB2X-CD4F`), copiar, ver status/dispositivo/expiração, excluir
- **Uso recente**: últimos registros de prints por aparelho/dia (limite grátis = 5/dia)

## Segurança
- Quem faz login com e-mail **fora** de `public.admins` entra no painel mas a RLS devolve vazio/erro nas consultas — nada vaza
- Excluir código já usado não derruba o Pro do cliente (a data `until` já está gravada no aparelho dele no momento da ativação)
- Se quiser trocar a senha: Authentication → Users → seu usuário → Edit

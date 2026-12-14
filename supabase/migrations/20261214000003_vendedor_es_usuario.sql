-- =====================================================================
-- Cada usuario es un vendedor. La "cuenta de venta" deja de gestionarse a
-- mano: cada miembro del espacio tiene exactamente una, con su nombre de
-- usuario, creada y archivada automáticamente con su acceso.
-- (Se conserva la tabla sales_accounts para no tocar envíos ni historial.)
-- =====================================================================

alter table public.sales_accounts
  add column if not exists user_id uuid references auth.users (id) on delete set null;
create unique index if not exists sales_accounts_workspace_user_key
  on public.sales_accounts (workspace_id, user_id) where user_id is not null;

create or replace function public.tg_member_seller()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.sales_accounts (workspace_id, platform, display_name, user_id, archived_at)
  select new.workspace_id, 'vinted', p.username, new.user_id,
         case when new.disabled_at is null then null else now() end
  from public.profiles p where p.id = new.user_id
  on conflict (workspace_id, user_id) where user_id is not null
  do update set display_name = excluded.display_name, archived_at = excluded.archived_at;
  return new;
end $$;

drop trigger if exists workspace_members_seller on public.workspace_members;
create trigger workspace_members_seller
  after insert or update of disabled_at on public.workspace_members
  for each row execute function public.tg_member_seller();

-- Miembros que ya existían
insert into public.sales_accounts (workspace_id, platform, display_name, user_id, archived_at)
select m.workspace_id, 'vinted', p.username, m.user_id, case when m.disabled_at is null then null else now() end
from public.workspace_members m join public.profiles p on p.id = m.user_id
on conflict (workspace_id, user_id) where user_id is not null do nothing;

-- Las cuentas manuales antiguas (sin usuario) se archivan; las de usuario no se editan a mano.
update public.sales_accounts set archived_at = coalesce(archived_at, now()) where user_id is null;
drop policy if exists accounts_insert on public.sales_accounts;
drop policy if exists accounts_update on public.sales_accounts;
revoke insert, update on public.sales_accounts from authenticated;

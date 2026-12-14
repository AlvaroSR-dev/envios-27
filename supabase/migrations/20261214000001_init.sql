-- =====================================================================
-- Envíos Familia — esquema inicial
-- Todas las tablas con RLS desde el comienzo. Autoría (created_by,
-- sent_by, actor_user_id) la fija SIEMPRE el servidor con auth.uid().
-- =====================================================================


-- ---------------------------------------------------------------------
-- Perfiles
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  avatar_object_key text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), split_part(new.email, '@', 1))
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Espacios y miembros
-- ---------------------------------------------------------------------
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  owner_user_id uuid not null references auth.users (id),
  created_at timestamptz not null default now()
);

create type public.member_role as enum ('owner', 'member', 'viewer');

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.member_role not null default 'member',
  joined_at timestamptz not null default now(),
  disabled_at timestamptz,
  primary key (workspace_id, user_id)
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  code text not null unique,
  role public.member_role not null default 'member',
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references auth.users (id)
);

-- Helpers de pertenencia (security definer para evitar recursión de RLS)
create or replace function public.is_member(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid() and m.disabled_at is null
  );
$$;

create or replace function public.can_write(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid() and m.disabled_at is null
      and m.role in ('owner', 'member')
  );
$$;

create or replace function public.is_owner(ws uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid() and m.disabled_at is null
      and m.role = 'owner'
  );
$$;

-- ---------------------------------------------------------------------
-- Cuentas de venta, transportistas, productos, envíos
-- ---------------------------------------------------------------------
create table public.sales_accounts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  platform text not null default 'vinted',
  display_name text not null check (char_length(display_name) between 1 and 60),
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.carriers (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  aliases text[] not null default '{}',
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 140),
  photo_object_key text,
  sku text,
  notes text,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create type public.shipment_status as enum ('pending', 'sent', 'archived');
create type public.code_type as enum ('qr', 'barcode', 'unknown');

create table public.shipments (
  id uuid primary key,  -- generado en cliente: clave idempotente para reintentos
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  sales_account_id uuid not null references public.sales_accounts (id),
  product_id uuid references public.products (id),
  product_title_snapshot text not null check (char_length(product_title_snapshot) between 1 and 140),
  product_photo_snapshot_key text,
  carrier_id uuid references public.carriers (id),
  carrier_label_snapshot text not null,
  status public.shipment_status not null default 'pending',
  label_object_key text not null,
  label_mime_type text not null check (label_mime_type in ('image/jpeg','image/png','image/heic','image/heif','image/webp','application/pdf')),
  label_file_name text not null,
  label_sha256 text not null check (label_sha256 ~ '^[0-9a-f]{64}$'),
  detected_code_type public.code_type not null default 'unknown',
  detected_code_value text,
  due_at timestamptz,
  notes text,
  version integer not null default 1,
  created_by uuid not null references auth.users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  sent_by uuid references auth.users (id),
  deleted_at timestamptz,
  constraint label_key_in_workspace check (label_object_key like workspace_id::text || '/%')
);

create index shipments_ws_status_created on public.shipments (workspace_id, status, created_at);
create index shipments_ws_account_status on public.shipments (workspace_id, sales_account_id, status);
create index shipments_product on public.shipments (product_id);
create index shipments_ws_hash on public.shipments (workspace_id, label_sha256);
create index shipments_title_fts on public.shipments using gin (to_tsvector('spanish', product_title_snapshot));
create index products_title_fts on public.products using gin (to_tsvector('spanish', title));

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  entity_type text not null,
  entity_id uuid not null,
  actor_user_id uuid references auth.users (id),
  action text not null,
  occurred_at timestamptz not null default now(),
  metadata jsonb not null default '{}'
);
create index audit_entity on public.audit_events (entity_type, entity_id, occurred_at);
create index audit_ws_time on public.audit_events (workspace_id, occurred_at desc);

-- ---------------------------------------------------------------------
-- Triggers de servidor: autoría, timestamps, transiciones y auditoría
-- ---------------------------------------------------------------------
create or replace function public.tg_set_author()
returns trigger language plpgsql as $$
begin
  new.created_by := auth.uid();       -- nunca se confía en el cliente
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;

create or replace function public.tg_shipment_before_update()
returns trigger language plpgsql as $$
begin
  -- Campos inmutables
  new.id := old.id;
  new.workspace_id := old.workspace_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.label_object_key := old.label_object_key;
  new.label_sha256 := old.label_sha256;
  new.label_mime_type := old.label_mime_type;

  -- Solo el propietario puede borrar/restaurar
  if new.deleted_at is distinct from old.deleted_at and not public.is_owner(old.workspace_id) then
    raise exception 'Solo el propietario del espacio puede eliminar o restaurar envíos' using errcode = '42501';
  end if;

  -- Transición de estado: sent_at/sent_by los fija el servidor
  if new.status is distinct from old.status then
    if new.status = 'sent' then
      new.sent_at := now();
      new.sent_by := auth.uid();
    elsif new.status = 'pending' then
      new.sent_at := null;
      new.sent_by := null;
    end if;
  else
    new.sent_at := old.sent_at;
    new.sent_by := old.sent_by;
  end if;

  new.version := old.version + 1;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.tg_product_before_update()
returns trigger language plpgsql as $$
begin
  new.id := old.id;
  new.workspace_id := old.workspace_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end $$;

create trigger shipments_author before insert on public.shipments
  for each row execute function public.tg_set_author();
create trigger shipments_before_update before update on public.shipments
  for each row execute function public.tg_shipment_before_update();
create trigger products_author before insert on public.products
  for each row execute function public.tg_set_author();
create trigger products_before_update before update on public.products
  for each row execute function public.tg_product_before_update();

-- Auditoría con metadatos minimizados (sin códigos ni datos personales)
create or replace function public.tg_audit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_action text;
  v_meta jsonb := '{}';
  n jsonb := to_jsonb(new);
  o jsonb;
begin
  if tg_op = 'INSERT' then
    v_action := 'created';
  elsif tg_op = 'UPDATE' then
    o := to_jsonb(old);
    -- acceso vía jsonb: no todas las tablas tienen status/deleted_at
    if (n -> 'status') is distinct from (o -> 'status') then
      v_action := 'status_changed';
      v_meta := jsonb_build_object('from', o -> 'status', 'to', n -> 'status');
    elsif (n -> 'deleted_at') is distinct from (o -> 'deleted_at') then
      v_action := case when n ->> 'deleted_at' is null then 'restored' else 'deleted' end;
    elsif (n -> 'archived_at') is distinct from (o -> 'archived_at') then
      v_action := case when n ->> 'archived_at' is null then 'unarchived' else 'archived' end;
    else
      v_action := 'updated';
      -- solo nombres de campos cambiados, nunca valores
      select coalesce(jsonb_agg(k), '[]') into v_meta
      from jsonb_each(n) e(k, v)
      where k not in ('updated_at', 'version') and (o -> k) is distinct from v;
      v_meta := jsonb_build_object('fields', v_meta);
    end if;
  end if;

  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_user_id, action, metadata)
  values (new.workspace_id, tg_table_name, new.id, auth.uid(), v_action, v_meta);
  return new;
end $$;

create trigger shipments_audit after insert or update on public.shipments
  for each row execute function public.tg_audit();
create trigger products_audit after insert or update on public.products
  for each row execute function public.tg_audit();
create trigger sales_accounts_audit after insert or update on public.sales_accounts
  for each row execute function public.tg_audit();

-- ---------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------
create or replace function public.create_workspace(p_name text)
returns public.workspaces language plpgsql security definer set search_path = public as $$
declare ws public.workspaces;
begin
  if auth.uid() is null then raise exception 'No autenticado' using errcode = '42501'; end if;
  insert into public.workspaces (name, owner_user_id) values (trim(p_name), auth.uid()) returning * into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws.id, auth.uid(), 'owner');
  insert into public.carriers (workspace_id, name, aliases) values
    (ws.id, 'Correos', '{correos}'),
    (ws.id, 'InPost', '{inpost}'),
    (ws.id, 'Vinted Go', '{"vinted go","vintedgo"}'),
    (ws.id, 'Otros', '{}');
  return ws;
end $$;

create or replace function public.create_invitation(p_workspace uuid, p_role public.member_role default 'member')
returns public.invitations language plpgsql security definer set search_path = public as $$
declare inv public.invitations;
begin
  if not public.is_owner(p_workspace) then raise exception 'Solo el propietario puede invitar' using errcode = '42501'; end if;
  if p_role = 'owner' then raise exception 'Rol no permitido' using errcode = '22023'; end if;
  -- límite de frecuencia: 10 invitaciones por hora
  if (select count(*) from public.invitations where workspace_id = p_workspace and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Demasiadas invitaciones, inténtalo más tarde' using errcode = '54000';
  end if;
  insert into public.invitations (workspace_id, code, role, created_by, expires_at)
  -- gen_random_uuid() es nativo de PostgreSQL 13+ (no depende del esquema de pgcrypto)
  values (p_workspace, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), p_role, auth.uid(), now() + interval '48 hours')
  returning * into inv;
  return inv;
end $$;

create or replace function public.accept_invitation(p_code text)
returns public.workspaces language plpgsql security definer set search_path = public as $$
declare inv public.invitations; ws public.workspaces;
begin
  if auth.uid() is null then raise exception 'No autenticado' using errcode = '42501'; end if;
  select * into inv from public.invitations
  where code = upper(trim(p_code)) and used_at is null and expires_at > now()
  for update;
  if not found then raise exception 'Invitación no válida o caducada' using errcode = 'P0002'; end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (inv.workspace_id, auth.uid(), inv.role)
  on conflict (workspace_id, user_id) do update set disabled_at = null, role = excluded.role;

  update public.invitations set used_at = now(), used_by = auth.uid() where id = inv.id;
  select * into ws from public.workspaces where id = inv.workspace_id;
  return ws;
end $$;

create or replace function public.remove_member(p_workspace uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_workspace) then raise exception 'Solo el propietario puede retirar miembros' using errcode = '42501'; end if;
  if p_user = (select owner_user_id from public.workspaces where id = p_workspace) then
    raise exception 'No se puede retirar al propietario' using errcode = '22023';
  end if;
  update public.workspace_members set disabled_at = now() where workspace_id = p_workspace and user_id = p_user;
  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_user_id, action)
  values (p_workspace, 'workspace_members', p_user, auth.uid(), 'member_removed');
end $$;

-- Cambio de estado con control optimista. Idempotente: si el envío ya
-- está en el estado destino, devuelve la fila sin error.
create or replace function public.set_shipment_status(
  p_id uuid, p_to public.shipment_status, p_expected public.shipment_status
)
returns public.shipments language plpgsql security invoker set search_path = public as $$
declare s public.shipments;
begin
  select * into s from public.shipments where id = p_id and deleted_at is null for update;
  if not found then raise exception 'Envío no encontrado' using errcode = 'P0002'; end if;
  if s.status = p_to then return s; end if;
  if s.status <> p_expected then
    raise exception 'CONFLICT: el estado actual es %', s.status using errcode = '40001';
  end if;
  update public.shipments set status = p_to where id = p_id returning * into s;
  return s;
end $$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.invitations enable row level security;
alter table public.sales_accounts enable row level security;
alter table public.carriers enable row level security;
alter table public.products enable row level security;
alter table public.shipments enable row level security;
alter table public.audit_events enable row level security;

-- Perfiles: uno mismo y compañeros de algún espacio
create policy profiles_select on public.profiles for select using (
  id = auth.uid() or exists (
    select 1 from public.workspace_members a
    join public.workspace_members b on a.workspace_id = b.workspace_id
    where a.user_id = auth.uid() and a.disabled_at is null and b.user_id = profiles.id
  )
);
create policy profiles_update on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy workspaces_select on public.workspaces for select using (public.is_member(id));
create policy workspaces_update on public.workspaces for update using (public.is_owner(id)) with check (public.is_owner(id));

create policy members_select on public.workspace_members for select using (public.is_member(workspace_id));
-- altas/bajas solo mediante RPC (security definer)

create policy invitations_select on public.invitations for select using (public.is_owner(workspace_id));

create policy accounts_select on public.sales_accounts for select using (public.is_member(workspace_id));
create policy accounts_insert on public.sales_accounts for insert with check (public.is_owner(workspace_id));
create policy accounts_update on public.sales_accounts for update using (public.is_owner(workspace_id)) with check (public.is_owner(workspace_id));

create policy carriers_select on public.carriers for select using (public.is_member(workspace_id));
create policy carriers_insert on public.carriers for insert with check (public.can_write(workspace_id));
create policy carriers_update on public.carriers for update using (public.is_owner(workspace_id)) with check (public.is_owner(workspace_id));

create policy products_select on public.products for select using (public.is_member(workspace_id));
create policy products_insert on public.products for insert with check (public.can_write(workspace_id));
create policy products_update on public.products for update using (public.can_write(workspace_id)) with check (public.can_write(workspace_id));

-- Envíos borrados solo visibles para el propietario (papelera)
create policy shipments_select on public.shipments for select using (
  public.is_member(workspace_id) and (deleted_at is null or public.is_owner(workspace_id))
);
create policy shipments_insert on public.shipments for insert with check (
  public.can_write(workspace_id)
  and exists (select 1 from public.sales_accounts a where a.id = sales_account_id and a.workspace_id = shipments.workspace_id)
  and (product_id is null or exists (select 1 from public.products p where p.id = product_id and p.workspace_id = shipments.workspace_id))
  and (carrier_id is null or exists (select 1 from public.carriers c where c.id = carrier_id and c.workspace_id = shipments.workspace_id))
);
create policy shipments_update on public.shipments for update using (public.can_write(workspace_id)) with check (public.can_write(workspace_id));
-- sin políticas DELETE: el borrado es lógico

create policy audit_select on public.audit_events for select using (public.is_member(workspace_id));
-- inserción solo vía triggers/RPC security definer

-- ---------------------------------------------------------------------
-- Storage privado: rutas "<workspace_id>/labels/..." y "<workspace_id>/products/..."
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'workspace-files', 'workspace-files', false, 15728640,
  array['image/jpeg','image/png','image/heic','image/heif','image/webp','application/pdf']
)
on conflict (id) do nothing;

create or replace function public.storage_workspace(p_name text)
returns uuid language plpgsql immutable as $$
begin
  return (split_part(p_name, '/', 1))::uuid;
exception when others then
  return null;
end $$;

create policy files_select on storage.objects for select using (
  bucket_id = 'workspace-files' and public.is_member(public.storage_workspace(name))
);
create policy files_insert on storage.objects for insert with check (
  bucket_id = 'workspace-files' and public.can_write(public.storage_workspace(name))
  and split_part(name, '/', 2) in ('labels', 'products')
);
-- Sobrescritura permitida solo a escritores (reintentos idempotentes de subida)
create policy files_update on storage.objects for update using (
  bucket_id = 'workspace-files' and public.can_write(public.storage_workspace(name))
);
create policy files_delete on storage.objects for delete using (
  bucket_id = 'workspace-files' and public.is_owner(public.storage_workspace(name))
);

-- Permisos explícitos (RLS sigue filtrando filas). El rol anon no accede a nada.
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, update on public.workspaces to authenticated;
grant select on public.workspace_members, public.invitations, public.audit_events to authenticated;
grant select, insert, update on public.sales_accounts, public.carriers, public.products, public.shipments to authenticated;
revoke all on all tables in schema public from anon;

revoke execute on function public.create_workspace(text) from public, anon;
revoke execute on function public.create_invitation(uuid, public.member_role) from public, anon;
revoke execute on function public.accept_invitation(text) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.set_shipment_status(uuid, public.shipment_status, public.shipment_status) from public, anon;
grant execute on function public.create_workspace(text) to authenticated;
grant execute on function public.create_invitation(uuid, public.member_role) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
grant execute on function public.set_shipment_status(uuid, public.shipment_status, public.shipment_status) to authenticated;

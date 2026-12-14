-- =====================================================================
-- Acceso por nombre de usuario (sin correo) para un grupo privado pequeño.
--  * Cada cuenta tiene un nombre de usuario único (a-z, 0-9, . _ -; 3-20).
--    Internamente Supabase Auth necesita un correo: la app usa uno sintético
--    <usuario>@usuarios.envios-familia.invalid que nunca recibe mensajes
--    (la confirmación por correo queda desactivada en el proyecto).
--  * "admin" es el administrador: solo él crea el espacio y da acceso a los
--    demás. Una cuenta nueva no ve nada hasta que admin la aprueba.
--  * El nombre de usuario no se puede cambiar después (nadie puede
--    renombrarse a "admin").
-- =====================================================================

alter table public.profiles add column if not exists username text;
update public.profiles set username = lower(split_part(u.email, '@', 1))
  from auth.users u where u.id = profiles.id and profiles.username is null;
alter table public.profiles alter column username set not null;
alter table public.profiles add constraint profiles_username_format check (username ~ '^[a-z0-9._-]{3,20}$');
create unique index if not exists profiles_username_key on public.profiles (username);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_username text := lower(trim(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1))));
begin
  if v_username !~ '^[a-z0-9._-]{3,20}$' then
    raise exception 'Nombre de usuario no válido' using errcode = '22023';
  end if;
  insert into public.profiles (id, display_name, username) values (new.id, v_username, v_username);
  return new;
end $$;

-- El nombre de usuario es inmutable: solo se puede editar el nombre visible.
revoke update on public.profiles from authenticated;
grant update (display_name, avatar_object_key) on public.profiles to authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and username = 'admin');
$$;

-- Solo admin crea espacios.
create or replace function public.create_workspace(p_name text)
returns public.workspaces language plpgsql security definer set search_path = public as $$
declare ws public.workspaces;
begin
  if not public.is_admin() then
    raise exception 'Solo el usuario admin puede crear el espacio' using errcode = '42501';
  end if;
  insert into public.workspaces (name, owner_user_id) values (trim(p_name), auth.uid()) returning * into ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (ws.id, auth.uid(), 'owner');
  insert into public.carriers (workspace_id, name, aliases) values
    (ws.id, 'Correos', '{correos}'),
    (ws.id, 'InPost', '{inpost}'),
    (ws.id, 'Vinted Go', '{"vinted go","vintedgo"}'),
    (ws.id, 'Otros', '{}');
  return ws;
end $$;

-- Cuentas que aún no tienen acceso al espacio (solo las ve su propietario).
create or replace function public.list_pending_users(p_workspace uuid)
returns table (user_id uuid, username text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_owner(p_workspace) then
    raise exception 'Solo el propietario puede ver las solicitudes' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.created_at from public.profiles p
    where p.id <> auth.uid()
      and not exists (
        select 1 from public.workspace_members m
        where m.workspace_id = p_workspace and m.user_id = p.id and m.disabled_at is null
      )
    order by p.created_at;
end $$;

create or replace function public.approve_user(p_workspace uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_owner(p_workspace) then
    raise exception 'Solo el propietario puede dar acceso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception 'Usuario no encontrado' using errcode = 'P0002';
  end if;
  insert into public.workspace_members (workspace_id, user_id, role)
  values (p_workspace, p_user, 'member')
  on conflict (workspace_id, user_id) do update set disabled_at = null, role = 'member';
  insert into public.audit_events (workspace_id, entity_type, entity_id, actor_user_id, action)
  values (p_workspace, 'workspace_members', p_user, auth.uid(), 'member_added');
end $$;

revoke execute on function public.is_admin() from public, anon;
revoke execute on function public.list_pending_users(uuid) from public, anon;
revoke execute on function public.approve_user(uuid, uuid) from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.list_pending_users(uuid) to authenticated;
grant execute on function public.approve_user(uuid, uuid) to authenticated;

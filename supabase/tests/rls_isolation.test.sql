-- Pruebas de aislamiento entre espacios (pgTAP). Ejecutar con: supabase test db
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- Usuarios ficticios (sin datos reales)
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test', '{"display_name":"Usuario A"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test', '{"display_name":"Usuario B"}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test', '{"display_name":"Intruso C"}');

create or replace function pg_temp.login(uid uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  select set_config('role', 'authenticated', true);
$$;

-- A crea espacio y cuenta, invita a B
select pg_temp.login('00000000-0000-0000-0000-00000000000a');
create temp table ctx as select (public.create_workspace('Casa')).id as ws;
grant all on ctx to authenticated;
insert into public.sales_accounts (workspace_id, display_name) select ws, 'Vinted A' from ctx;
create temp table inv as select (public.create_invitation((select ws from ctx))).code as code;
grant all on inv to authenticated;

insert into public.shipments (id, workspace_id, sales_account_id, product_title_snapshot, carrier_label_snapshot,
  label_object_key, label_mime_type, label_file_name, label_sha256, created_by)
select '11111111-1111-1111-1111-111111111111', ws, (select id from public.sales_accounts limit 1), 'Camiseta', 'Correos',
  ws::text || '/labels/11111111-1111-1111-1111-111111111111/label.png', 'image/png', 'label.png', repeat('a', 64),
  '00000000-0000-0000-0000-00000000000c' -- intento de falsificar autoría
from ctx;

select is((select created_by from public.shipments limit 1), '00000000-0000-0000-0000-00000000000a'::uuid,
  'created_by lo fija el servidor, no el cliente');
select is((select count(*)::int from public.audit_events where action = 'created' and entity_type = 'shipments'), 1,
  'alta auditada');

-- B acepta invitación y marca enviado
select pg_temp.login('00000000-0000-0000-0000-00000000000b');
select lives_ok($$ select public.accept_invitation((select code from inv)) $$, 'B acepta invitación');
select is((select count(*)::int from public.shipments), 1, 'B ve el envío del espacio');
select lives_ok($$ select public.set_shipment_status('11111111-1111-1111-1111-111111111111', 'sent', 'pending') $$, 'B marca enviado');
select is((select sent_by from public.shipments limit 1), '00000000-0000-0000-0000-00000000000b'::uuid, 'sent_by = B');
select lives_ok($$ select public.set_shipment_status('11111111-1111-1111-1111-111111111111', 'sent', 'pending') $$,
  'repetir la misma mutación es idempotente');
select throws_ok($$ select public.set_shipment_status('11111111-1111-1111-1111-111111111111', 'archived', 'pending') $$,
  '40001', null, 'estado esperado distinto -> conflicto');
select throws_ok($$ update public.shipments set deleted_at = now() $$, '42501', null, 'miembro no puede borrar');

-- C (no miembro) no ve nada
select pg_temp.login('00000000-0000-0000-0000-00000000000c');
select is((select count(*)::int from public.shipments), 0, 'no miembro no lee envíos');
select is((select count(*)::int from public.audit_events), 0, 'no miembro no lee auditoría');
select is((select count(*)::int from storage.objects where bucket_id = 'workspace-files'), 0, 'no miembro no lista archivos');

select * from finish();
rollback;

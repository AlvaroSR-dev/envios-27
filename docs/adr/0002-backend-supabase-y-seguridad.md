# ADR 0002 — Backend Supabase, RLS y autoría en servidor

Estado: aceptado · 2026-12-14

## Decisión
- Supabase gestionado: PostgreSQL + Auth + Storage privado. Acceso por nombre de usuario y contraseña
  (correo interno sintético `<usuario>@usuarios.envios-familia.invalid`, confirmación de correo
  desactivada). `admin` crea el espacio y aprueba las cuentas nuevas (migración 0002); el nombre de
  usuario es inmutable.
- RLS activado en **todas** las tablas desde la primera migración. Helpers `is_member`, `can_write`,
  `is_owner` (security definer) evitan recursión de políticas.
- Autoría fijada por el servidor: triggers sobrescriben `created_by`, `sent_by`, `sent_at`,
  `updated_at` con `auth.uid()`/`now()`. El cliente no puede falsificar quién subió o envió algo.
- Campos inmutables (espacio, clave y hash de la etiqueta, autor) protegidos por trigger.
- Borrado lógico (`deleted_at`) solo para propietarios; los envíos borrados solo los ve el propietario (papelera).
- Auditoría por triggers en `shipments`, `products` y `sales_accounts`: guarda acción, actor, fecha y
  metadatos mínimos (estado anterior/nuevo o **nombres** de campos cambiados, nunca valores ni códigos).
- Invitaciones por código: siguen en la base de datos, pero la app ya no las usa (las sustituye la
  aprobación de admin).
- Storage: bucket privado `workspace-files`, límite 15 MB, MIME permitidos (JPEG, PNG, HEIC/HEIF,
  WEBP, PDF). Rutas `<workspace_id>/labels|products/...`; las políticas comprueban la pertenencia
  usando el primer segmento. Acceso por URL firmada de 120 s.
- Sin `service_role` en el cliente. Edge Functions no son necesarias en el MVP.

## Pendiente antes de publicar
Elegir región (UE recomendada), copias de seguridad/PITR, entornos separados (dev/staging/prod),
escaneo de malware de subidas si el plan de Supabase lo ofrece y revisión legal de privacidad.

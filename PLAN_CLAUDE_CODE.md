# Plan de producto y desarrollo: gestor familiar de etiquetas de envío

## 1. Objetivo

Construir una aplicación multiplataforma para centralizar etiquetas digitales asociadas a ventas de Vinted u otros marketplaces. Varias personas pueden cargar etiquetas desde sus móviles Android, indicando quién las cargó y a qué cuenta de venta pertenecen. Desde un iPhone principal se consulta una cola ordenada, se identifica cada paquete mediante nombre y foto del producto, se abre rápidamente su QR o código de barras y se marca como enviado.

La aplicación organiza copias de etiquetas proporcionadas por los usuarios. No inicia sesión en Vinted, no genera etiquetas de transportistas ni altera los códigos emitidos por Vinted. La etiqueta original y el transportista correcto siempre son la referencia para el envío.

## 2. Requisitos de producto

### Obligatorios para la primera versión

- Android e iOS con la misma experiencia y datos sincronizados.
- Acceso de varias personas a un mismo espacio de trabajo familiar, cada una con su usuario.
- Registro de autoría: quién creó/importó cada pedido, cuándo y quién cambió su estado.
- Varias cuentas de Vinted (o perfiles de venta) como etiquetas organizativas; no se conectan sus credenciales.
- Bandeja unificada de pendientes, ordenada y buscable.
- Cada tarjeta muestra título del producto, foto, transportista, cuenta Vinted, persona que lo cargó y estado.
- Acción primaria grande “Abrir código”; vista de código a pantalla completa con buen contraste, zoom/encuadre, brillo alto temporal y funcionamiento sin conexión tras sincronizar/descargar.
- Acción “Marcar como enviado”, con fecha, autor del cambio y confirmación/deshacer breve.
- Importación de imágenes (JPG/PNG/HEIC), PDF y, si el sistema lo permite, compartir desde la aplicación de origen.
- Captura o selección de foto/imagen desde Android y iPhone.
- Código QR o código de barras; preservar siempre el original y detectar tipo/código cuando sea posible.
- Alta manual de productos y selección del producto al importar una etiqueta.
- Edición manual del título, transportista, cuenta y metadatos cuando el reconocimiento automático falle.
- Gestión de imágenes de producto y miniatura en las listas.
- Registro de actividad mínimo y recuperación ante errores de sincronización.

### Decisión de flujo: híbrido

Soportar ambos modos, ya que el usuario puede preferir capturar la venta ya realizada o asociar la etiqueta a un catálogo preparado:

1. **Importar etiqueta y crear pedido rápido:** seleccionar archivo/imagen, asignar cuenta de Vinted y transportista, escribir el producto o crear uno nuevo; asociar foto opcional; guardar como pendiente.
2. **Catálogo primero:** crear productos con nombre y foto; al vender, seleccionar producto existente y añadir la etiqueta, cuenta y transportista.

En ambos casos se crea una entidad de envío/venta separada del producto de catálogo. Un producto puede venderse varias veces y tener varias etiquetas históricas. El pedido conserva una instantánea del nombre/foto para que editar el catálogo no cambie ventas antiguas.

## 3. Usuarios y permisos

- **Propietario del espacio:** crea el espacio, invita y retira miembros, gestiona cuentas de venta y puede eliminar/restaurar registros.
- **Miembro:** crea/edita pedidos y productos, ve pedidos compartidos y marca envíos.
- **Solo lectura** (opcional para una iteración posterior): consulta y abre códigos, sin modificar estados.
- Para MVP, el espacio familiar es el límite de acceso. Una persona puede pertenecer a varios espacios en el futuro.
- El perfil de usuario contiene nombre visible, correo de autenticación y avatar opcional. Mostrar el nombre visible junto a “Subido por”.
- El historial registra `actor_user_id`, acción, entidad, fecha y cambios pertinentes. No registrar contenido sensible innecesario.

## 4. UX y pantallas

### Navegación móvil

1. **Pendientes** (pantalla inicial): lista por fecha de creación o fecha límite; filtro por cuenta, transportista y usuario; búsqueda por producto/código; contador de pendientes.
2. **Enviado**: historial con fecha y persona que marcó el envío; opción de reabrir si fue un error, auditada.
3. **Añadir**: “Importar etiqueta” y “Elegir del catálogo”.
4. **Catálogo**: buscar/crear/editar producto, foto, notas/SKU opcional.
5. **Ajustes**: miembros, cuentas de venta, transportistas, sincronización, exportación y privacidad.

### Tarjeta de pendiente

- Foto pequeña a la izquierda; título, cuenta/perfil y transportista claramente legibles.
- Línea secundaria: “Subido por Ana · hace 20 min” y, opcionalmente, fecha límite.
- Botón primario prominente “Abrir QR/código”. Estado distinto si el archivo todavía no se ha descargado al dispositivo.
- Botón secundario “Marcar enviado”. No completar por abrir el código.
- Etiqueta “QR” o “Barras” detectada, sin depender de ella para mostrar el archivo original.

### Vista de código

- Mostrar la imagen/PDF original de manera íntegra, sin recortar ni recomprimir el código.
- Atajo a pantalla completa; mantener pantalla activa mientras está abierta; pedir brillo máximo temporal solo en móvil y restaurarlo al salir.
- Si la imagen contiene texto de fallback (p. ej. código alfanumérico de Correos/Vinted Go), OCR opcional para mostrarlo y copiarlo; siempre permitir volver al original.
- PDF con zoom/páginas. Si se detecta un código, puede ofrecerse botón “Ampliar código”, pero no sustituir el original.
- Indicador de descarga offline y acción “Guardar en este dispositivo”.

### Incorporación/importación

- Compartir hoja nativa: seleccionar esta app desde Vinted, correo, Fotos o Archivos cuando el SO proporcione un archivo compartible.
- Importar imagen/PDF desde selector del sistema.
- Formulario de alta manual: cuenta, transportista, producto, foto, fecha de envío opcional, nota opcional.
- El uploader se obtiene de la sesión autenticada y no puede elegirse libremente para falsificar autoría.
- No inferir el nombre de comprador/destinatario por defecto. Los ejemplos contienen datos personales: evitar almacenar esos campos salvo que se añadan explícitamente en una fase posterior.

## 5. Datos y modelo

Usar UUID para IDs, timestamps UTC en servidor, borrado lógico para entidades relevantes y migraciones versionadas.

### Entidades iniciales

- `workspaces`: `id`, `name`, `owner_user_id`, `created_at`.
- `workspace_members`: `workspace_id`, `user_id`, `role`, `joined_at`, `disabled_at`.
- `sales_accounts`: `id`, `workspace_id`, `platform` (Vinted inicialmente), `display_name` (ej. Vinted Ana), `created_at`, `archived_at`.
- `carriers`: catálogo extensible, inicialmente Correos, InPost, Vinted Go, Otros; permitir etiqueta visible personalizada y alias.
- `products`: `id`, `workspace_id`, `title`, `photo_object_key`, `sku` opcional, `notes`, `created_by`, timestamps, `archived_at`.
- `shipments`: `id`, `workspace_id`, `sales_account_id`, `product_id` nullable, `product_title_snapshot`, `product_photo_snapshot_key` nullable, `carrier_id` nullable + `carrier_label_snapshot`, `status` (`pending`, `sent`, `archived`), `label_object_key`, `label_mime_type`, `label_file_name`, `label_sha256`, `detected_code_type` (`qr`, `barcode`, `unknown`), `detected_code_value` nullable/cifrado si se persiste, `due_at` nullable, `notes`, `created_by`, `created_at`, `updated_at`, `sent_at`, `sent_by`, `deleted_at`.
- `audit_events`: `id`, `workspace_id`, `entity_type`, `entity_id`, `actor_user_id`, `action`, `occurred_at`, `metadata` minimizada (p. ej. estado anterior/nuevo). Acceso solo de miembros autorizados.
- `device_sync_state` local: última sincronización, archivos descargados, cola de mutaciones offline; no hace falta replicarla al backend.

Índices: `shipments(workspace_id,status,created_at)`, `shipments(workspace_id,sales_account_id,status)`, `shipments(product_id)`, `audit_events(entity_type,entity_id,occurred_at)`. Añadir búsqueda full text del título si el motor lo soporta.

### Archivos

- Guardar originales en almacenamiento privado de objetos, nunca en un bucket público.
- Base de datos contiene claves internas y metadatos, no URLs públicas permanentes.
- Servir mediante URLs firmadas de corta duración o proxy autenticado. Autorizar cada acceso por pertenencia al espacio.
- Generar miniatura solo para imágenes de producto/listado; no transformar la etiqueta original.
- Límite inicial configurable (p. ej. 15 MB por archivo; permitir PDF y formatos móviles comunes); validar MIME real, extensión y tamaño.
- Calcular hash para detectar importaciones duplicadas y mostrar advertencia, sin fusionar silenciosamente pedidos que podrían ser ventas distintas.
- Política de retención configurable; papelera con periodo de recuperación y borrado definitivo posterior.

## 6. Arquitectura recomendada

### Cliente

- **React Native + Expo + TypeScript** para Android/iOS y opcionalmente web con React Native Web. Permite entrega rápida, una base de código y acceso a cámara, galería, compartir, brillo y almacenamiento seguro mediante módulos nativos.
- Expo Router para rutas; TanStack Query para consultas/cache y mutaciones; formularios con validación tipada.
- Capa de repositorios/servicios independiente de pantallas (`ShipmentRepository`, `ProductRepository`, `FileStorage`, `AuthProvider`) para poder cambiar backend o añadir integraciones.
- Caché SQLite/almacenamiento local cifrado cuando sea posible para lista y archivos descargados; cola de operaciones offline con claves idempotentes. Backend es autoridad; conflictos se resuelven con versiones/`updated_at` y aviso si ambos usuarios editaron el mismo pedido.
- Diseño adaptable: móvil primero; web de escritorio en fase posterior reutilizando dominio y componentes accesibles.

### Backend

Opción recomendada para MVP escalable: **Supabase gestionado** (PostgreSQL, Auth, Storage privado, políticas RLS, Edge Functions solo cuando haya lógica privilegiada). Evita construir autenticación, permisos y almacenamiento desde cero y permite migrar PostgreSQL a infraestructura propia si crece el producto.

- Auth por correo con enlace mágico o contraseña; añadir Apple/Google cuando la experiencia lo justifique. Para compartir en familia, invitaciones de un solo uso con caducidad.
- PostgreSQL con RLS en todas las tablas: usuario solo puede leer/escribir datos de espacios donde es miembro; rol propietario para administrar miembros. Nunca confiar solo en filtros del cliente.
- Storage privado con rutas particionadas por `workspace_id`; políticas basadas en membresía y límites de archivo.
- Regiones de alojamiento y copias de seguridad elegidas según residencia de usuarios y requisitos vigentes. Documentar ubicación/proveedor y plan de recuperación.
- Entornos separados: local/desarrollo, staging y producción. Variables y secretos fuera del repositorio.

### Estructura sugerida del repositorio

```text
apps/
  mobile/                 # Expo iOS/Android
  web/                    # fase web; puede compartir app si RN Web encaja
packages/
  domain/                 # entidades, validación, reglas y casos de uso
  ui/                     # componentes compartidos
  data/                   # contratos/repositorios y cliente backend
  config/                 # lint, TS, tema
supabase/
  migrations/
  seed.sql
docs/
  product/                # este plan, decisiones, flujos
```

Si Claude Code decide mantener una sola app Expo con web inicialmente, conservar límites lógicos equivalentes y no crear paquetes vacíos prematuramente.

## 7. Reconocimiento de etiquetas

Las imágenes de referencia demuestran que no se debe asumir un único formato:

- `barcode correos.jpeg`: pantalla de Correos con código lineal y texto de respaldo. La etiqueta debe conservarse completa para mostrar el texto y las instrucciones, no solo el barcode.
- `qr inpost.jpeg`: QR de alta densidad con detalles del transportista y pedido.
- `qr vinted go.jpeg`: QR y código numérico de respaldo.

Pipeline opcional y no bloqueante:

1. Validar archivo y calcular hash localmente.
2. Mostrar vista previa y pedir transportista/cuenta/producto si faltan.
3. Intentar detectar QR/código de barras y OCR en el dispositivo usando librerías mantenidas; no subir la imagen a un servicio de IA/OCR externo por defecto.
4. Usar detección para facilitar búsqueda y ampliar el código; si falla, guardar de todos modos el archivo.
5. Nunca regenerar, reconstruir o “corregir” un código extraído. Conservar original y permitir que usuario valide datos reconocidos.

Para el MVP, la detección automática puede posponerse: los flujos manuales deben funcionar desde el día uno. Las bibliotecas de lectura deben verificarse frente a los tres ejemplos reales sin guardar/copiar sus códigos en documentación o logs.

## 8. Seguridad y privacidad

- Tratar códigos de envío, nombres/fotos de productos y capturas como datos privados; las capturas pueden incluir nombres/datos del comprador.
- No solicitar ni guardar contraseñas/cookies/token de Vinted. No automatizar scraping ni depender de endpoints no oficiales.
- HTTPS en tránsito, cifrado del proveedor en reposo y cifrado local de tokens con Keychain/Keystore. No almacenar tokens en AsyncStorage.
- RLS y pruebas de permisos: un usuario de otro espacio no puede consultar registros ni acceder a archivos por URL/ID manipulado.
- No incluir QR/barcode, nombre del destinatario, URL firmada ni tokens en analytics, crash reports o logs.
- Permitir exportar y borrar datos; cerrar cuenta/retirar miembro invalida sesiones y acceso a archivos del espacio de acuerdo con su rol.
- Limitar frecuencia de login/invitaciones y validar uploads contra malware/tipos permitidos en backend si la infraestructura ofrece escaneo.
- El onboarding debe explicar que el archivo se comparte con miembros del espacio familiar.
- Política de privacidad, términos, consentimientos y requisitos de App Store/Google Play deben revisarse antes de publicación, según jurisdicción y estado regulatorio vigente.

## 9. Sincronización y uso offline

- Lista y metadatos se sincronizan en segundo plano y al volver al primer plano.
- Al abrir una etiqueta que aún no está local, descargarla y conservarla con protección local; opcional descarga previa de todas las pendientes con Wi-Fi.
- Acceso offline a los datos/códigos descargados; no prometer acceso offline a etiquetas nunca descargadas.
- “Marcar enviado” offline crea mutación pendiente con UUID idempotente; sincronizar cuando haya conexión y mostrar claramente “Pendiente de sincronizar”.
- Si hay conflicto de estado, mostrar último estado remoto y ofrecer resolver; cada transición queda en auditoría.
- Selector de espacio en cabecera, especialmente si el usuario pertenece a más de un hogar/equipo.

## 10. Alcance y fases

### Fase 0 — Fundamentos y decisiones

- Confirmar Expo/React Native, Supabase y región.
- Crear documento de arquitectura, riesgos y ADRs.
- Definir tema, navegación, entidades, permisos y esquema SQL/RLS inicial.
- Configurar CI, lint, formato, tipos, secretos, entornos y proceso de migración.

### Fase 1 — MVP útil de extremo a extremo

- Registro/login y creación de espacio.
- Invitación de miembros y roles propietario/miembro.
- Alta de cuentas de venta y transportistas.
- Catálogo básico con foto y título.
- Crear envío desde archivo/captura o desde producto existente.
- Carga privada de imagen/PDF, lista compartida de pendientes e historial enviado.
- Vista rápida original de QR/barcode, búsqueda/filtros, marcar enviado y auditoría.
- Offline para pedidos/etiquetas descargados, mensajes de sincronización.
- Ejecutar pruebas de permisos y flujos con dispositivos Android e iPhone reales.

### Fase 2 — Pulido y automatización asistida

- Importación desde hoja compartir mejorada y captura directa desde cámara.
- Detección local de QR/barcode/OCR y sugerencias de transportista.
- Deduplicación sugerida, filtros guardados y fechas límite/notificaciones.
- Optimización de thumbnails, descargas y cola offline.
- Exportación CSV y archivo comprimido protegido con datos seleccionados.

### Fase 3 — Web de escritorio

- Dashboard responsivo para consulta y edición, altas por arrastrar/soltar y gestión de catálogo.
- Reutilizar servicios y reglas de dominio; autenticar con los mismos espacios.
- Atajos de teclado y vista de impresión opcional si se solicita; no reinterpretar los códigos.

### Fase 4 — Extensión de producto

- Más marketplaces y campos configurables por plataforma.
- Integración oficial con proveedores si hay APIs y autorización adecuadas.
- Roles detallados, varios equipos, estadísticas, reglas de archivo, recordatorios y webhooks.
- No añadir automatización de cuenta Vinted sin API oficial y revisión expresa de términos/seguridad.

## 11. Criterios de aceptación del MVP

1. Una persona carga desde Android una captura de QR y elige su usuario autenticado, cuenta, transportista y producto; el registro muestra autoría correcta.
2. Otra persona abre la app en iPhone y ve el envío pendiente con nombre/foto, transportista, cuenta y uploader.
3. El botón abre el original legible en pantalla completa; el QR/barcode no se recorta ni altera. Funciona sin red si se descargó antes.
4. Un barcode lineal y dos QR de formatos visuales distintos pueden guardarse manualmente aunque el detector no los reconozca.
5. Se puede marcar enviado, ver quién/cuándo lo marcó y deshacer/corregir con historial.
6. Usuarios no miembros no pueden leer metadatos ni archivos mediante consultas directas o URL manipulada.
7. El catálogo permite preparar productos y asociar etiquetas en ventas repetidas sin sobrescribir el historial anterior.
8. Reintentar una subida o mutación por pérdida de red no crea duplicados silenciosos.

## 12. Instrucciones operativas para Claude Code

1. Antes de programar, inspeccionar el repositorio y las versiones actuales de herramientas; conservar datos existentes y no sobrescribir assets.
2. Leer este plan y producir una lista de decisiones abiertas. Elegir defaults compatibles con el objetivo y documentarlos en `docs/adr/`.
3. Implementar verticalmente: autenticación/espacio → importar etiqueta → consultar en segundo dispositivo → marcar enviado. Mantener el proyecto ejecutable tras cada fase.
4. Definir tipos y validación compartida; la UI no debe contener reglas de permisos.
5. Todas las migraciones incluyen RLS y políticas de Storage desde el comienzo; no posponer seguridad a una fase final.
6. Añadir pruebas automatizadas de dominio, sincronización y aislamiento de espacios; pruebas de integración de backend y una lista de verificación manual en iOS/Android.
7. Añadir telemetría mínima con consentimiento y sin PII/códigos; documentar retención.
8. Mantener `README.md` con setup local, variables requeridas, migraciones, build móvil, ejecución web y despliegue.
9. No incluir secretos, códigos de QR de ejemplo ni datos personales de las capturas en fixtures, commits o capturas de pantalla.
10. Para cada entrega informar archivos, decisiones, comandos de verificación y limitaciones conocidas.

## 13. Decisiones por confirmar antes de una publicación

El desarrollo puede comenzar con defaults; concretar estas preferencias antes del lanzamiento:

- Nombre de la app y del espacio de trabajo.
- Si la lista debe agruparse primero por cuenta, fecha límite o fecha de alta.
- Duración de conservación de etiquetas enviadas.
- Invitaciones por email o código/enlace.
- Tamaño de familia/equipo y presupuesto de backend.
- Nombre/foto de los productos como datos obligatorios u opcionales.
- Si se requiere web desde el MVP o basta móvil en la primera salida.
- Política de copia offline en dispositivos compartidos y borrado remoto al cerrar sesión.


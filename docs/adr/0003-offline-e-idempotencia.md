# ADR 0003 — Uso offline, cola de mutaciones e idempotencia

Estado: aceptado · 2026-12-14

## Decisión
- **Lecturas**: cada lista se guarda tras una respuesta correcta (`data/cache.ts`). Sin red se sirve la
  última copia con el aviso "Sin conexión · datos de hace X".
- **Etiquetas**: al abrirlas en móvil se descargan a `Paths.document/labels` y quedan disponibles
  offline. Opción "Descargar todas las pendientes". En web no hay copia offline (se documenta).
- **Escrituras de envíos** (alta y cambio de estado) pasan por `OfflineQueue`:
  - FIFO persistente; se reintenta al recuperar red, al volver a primer plano o manualmente.
  - El alta usa un UUID generado en cliente como id del envío y clave del archivo determinista:
    reintentar sube al mismo objeto (`upsert`) y el `INSERT` duplicado (`23505`) se trata como éxito.
  - El cambio de estado usa `set_shipment_status(id, to, expected)`: idempotente si ya está en el
    destino; si el estado real difiere del esperado devuelve conflicto (`40001`), la entrada pasa a
    "fallida" y se recarga el estado remoto.
  - Errores de red = transitorios (se mantiene el orden); errores del servidor = permanentes (visibles
    en Ajustes › Sincronización con Reintentar/Descartar).
  - "Deshacer" antes de sincronizar reemplaza el cambio pendiente del mismo envío.
- El archivo elegido se copia a `Paths.document/outbox` para sobrevivir a limpiezas de caché del sistema.
- Al cerrar sesión se borran caché, cola, etiquetas descargadas y outbox (dispositivos compartidos).

## Limitaciones
- Ediciones de metadatos, catálogo y ajustes requieren conexión.
- La caché de metadatos (AsyncStorage) no está cifrada; los tokens sí (SecureStore troceado).
  Si se requiere cifrado completo: SQLCipher o clave en SecureStore + AES.

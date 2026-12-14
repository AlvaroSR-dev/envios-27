# ADR 0004 — Tratamiento de etiquetas y privacidad

Estado: aceptado · 2026-12-14

## Decisión
- Se conserva el archivo original sin recortar, reescalar ni recomprimir (selector con `quality: 1`,
  sin edición). La vista de código muestra el original completo (texto de respaldo incluido).
- Validación por contenido ("magic bytes") además de extensión y tamaño; hash SHA-256 en el
  dispositivo para avisar de duplicados sin fusionar pedidos.
- Tipo de código (QR/Barras/No sé) lo indica la persona en el MVP. La detección automática y el OCR
  quedan para la fase 2, siempre en el dispositivo y sin sustituir el original.
- `detected_code_value` existe en el esquema pero el MVP no lo rellena (evita persistir códigos).
- No se extraen ni guardan datos del comprador; la nota del formulario lo recuerda.
- Sin analítica en el MVP. Si se añade: con consentimiento y sin códigos, URLs firmadas ni PII.
- Los ejemplos de `*.jpeg` del repositorio no se usan en fixtures, tests ni capturas: las pruebas
  generan imágenes sintéticas.

## Valores por defecto elegidos (por confirmar antes de publicar)
| Decisión abierta | Default |
| --- | --- |
| Nombre | "Envíos 27" |
| Orden de la bandeja | Fecha de alta ascendente (lo más antiguo primero); filtros por cuenta/transportista/persona |
| Retención de etiquetas enviadas | Indefinida en el MVP; papelera sin purga automática |
| Invitaciones | Código de un solo uso (48 h) |
| Foto de producto | Opcional; nombre obligatorio |
| Web en el MVP | Sí, misma app (sin offline de etiquetas) |
| Offline en dispositivos compartidos | Borrado local al cerrar sesión |

# Checklist manual (Android + iPhone reales, con Supabase)

Usar imágenes de prueba propias, no etiquetas reales con datos de compradores.

## Cuentas y espacio
- [ ] Persona A crea el usuario `admin` (sin correo) y crea el espacio.
- [ ] A crea las cuentas de venta "Vinted A" y "Vinted B".
- [ ] B (en otro móvil) crea su usuario y ve "Esperando acceso"; A le da acceso en Ajustes y B entra solo.
- [ ] Reutilizar el mismo código falla; un código caducado falla.

## Criterios de aceptación del plan
1. [ ] En Android, B importa una captura de QR desde Galería, elige cuenta, transportista y producto nuevo
       con foto. La tarjeta muestra "Subido por B".
2. [ ] En iPhone, A ve el envío con nombre, foto, transportista, cuenta y "Subido por B".
3. [ ] "Abrir QR" muestra el original completo y legible, con el brillo al máximo y la pantalla
       activa. Al salir se restaura el brillo. En modo avión, una etiqueta abierta antes se vuelve a abrir.
4. [ ] Se guardan una etiqueta de código de barras lineal y dos QR de formatos distintos eligiendo
       "No sé" como tipo, sin errores.
5. [ ] A marca enviado; aparece "Enviado por A" y la hora. "Deshacer" la devuelve a pendiente.
       El historial muestra las tres acciones con su autor.
6. [ ] Un usuario C de otro espacio no ve nada: probar consultas REST directas con su token a
       `shipments`, `audit_events` y `storage/v1/object/workspace-files/<ruta>` (todas vacías o 403).
7. [ ] Desde el catálogo, "Vender" el mismo producto dos veces. Editar el título del producto no cambia
       los envíos anteriores.
8. [ ] En modo avión: marcar enviado y crear un envío. Aparece "Pendiente de sincronizar". Al recuperar
       red se sincroniza una sola vez (sin duplicados), incluso tras cerrar y abrir la app entre medias.

## Otros
- [ ] Un PDF se abre en iPhone dentro de la app; en Android con el visor del sistema.
- [ ] Un archivo .exe renombrado a .jpg se rechaza. Un archivo de más de 15 MB se rechaza.
- [ ] Importar la misma etiqueta dos veces muestra el aviso de duplicado.
- [ ] Un miembro no puede mover a la papelera; el propietario sí y puede restaurar.
- [ ] Retirar a B: B deja de ver envíos y archivos al refrescar.
- [ ] Cerrar sesión borra las etiquetas descargadas (comprobar que en modo avión ya no se abren).

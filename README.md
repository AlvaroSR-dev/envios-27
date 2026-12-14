# Envíos 27

App multiplataforma (Android, iOS y web) para centralizar las etiquetas de envío de ventas en Vinted
u otros marketplaces. Varias personas suben etiquetas (QR o código de barras) desde sus móviles y
cualquiera del espacio familiar las consulta en una cola común, abre el código a pantalla completa y
lo marca como enviado. Cada cambio queda registrado con su autor.

La app **no** se conecta a Vinted ni guarda sus credenciales, y **no** genera ni modifica códigos:
guarda una copia del original tal como la emitió el transportista.

Plan de producto: [PLAN_CLAUDE_CODE.md](PLAN_CLAUDE_CODE.md) · Decisiones: [docs/adr](docs/adr) ·
Verificación manual: [docs/checklist-manual.md](docs/checklist-manual.md)

## Estructura

```text
apps/mobile/            App Expo (SDK 58, React Native 0.88, Expo Router, TypeScript)
  src/app/              Rutas (pantallas)
  src/domain/           Tipos, validación y reglas puras (+ tests)
  src/data/             Contrato Backend, Supabase, modo demo, cola offline, caché, archivos
  src/ui/               Componentes compartidos
supabase/
  migrations/           Esquema SQL con RLS, Storage privado, triggers de auditoría y RPCs
  tests/                Pruebas pgTAP de aislamiento entre espacios
  seed.sql
docs/adr/               Decisiones de arquitectura
```

Se mantiene una sola app Expo con límites lógicos (`domain` / `data` / `ui`) en lugar de paquetes
separados todavía vacíos (ver ADR 0001).

## Puesta en marcha local

Requisitos: Node 20+ (probado con Node 26) y npm.

```powershell
cd apps/mobile
npm install
npm run web        # navegador
npm run android    # Expo Go / emulador Android
npm run ios        # requiere macOS o Expo Go en un iPhone
```

Sin variables de entorno la app arranca en **modo demostración**: todo se guarda en el propio
dispositivo/navegador, sin sincronización. Sirve para probar los flujos; no lo uses con datos reales.

### Con Supabase (sincronización real entre móviles)

1. Crea un proyecto en Supabase (elige región UE si los usuarios están en España).
2. Aplica la migración:
   - con la CLI: `supabase link --project-ref <ref>` y `supabase db push`, o
   - pegando en el SQL Editor, en orden, `supabase/migrations/20261214000001_init.sql` y
     `20261214000002_usuarios.sql` y `20261214000003_vendedor_es_usuario.sql`.
3. En Authentication › Sign In / Providers deja Email activado y **desactiva "Confirm email"**: el
   acceso es por nombre de usuario y la app usa un correo interno que nunca recibe mensajes.
4. Copia `apps/mobile/.env.example` a `apps/mobile/.env.local` y rellena URL y anon key.
5. Reinicia `npm run web` / `npx expo start`.

Pruebas de RLS (requieren Supabase CLI + Docker): `supabase start` y `supabase test db`.

### Acceso (usuario + contraseña, sin correo)

- La primera vez, cada persona pulsa "Primera vez: crear usuario", elige un nombre (3-20 caracteres:
  letras sin acentos, números, `.`, `_`, `-`) y una contraseña de al menos 6 caracteres.
- `admin` es el administrador: créalo tú primero. Es el único que puede crear el espacio y quien da
  acceso a los demás en Ajustes → Solicitudes de acceso. Una cuenta nueva no ve nada hasta entonces.
- Cada usuario es también un vendedor (con su mismo nombre); se crea solo al darle acceso.
- El nombre de usuario no se puede cambiar después. Si alguien olvida su contraseña, se cambia desde
  el panel de Supabase (Authentication → Users).

## Comandos de verificación

```powershell
cd apps/mobile
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm test            # node --test: dominio y cola offline
```

## Builds móviles

No se distribuyen apps nativas: se usa la web instalada (ver "Despliegue web"). El código sigue
siendo una app Expo, así que para desarrollar en un móvil basta con Expo Go (`npx expo start`).
Si algún día hiciera falta un APK/IPA, habría que volver a configurar una compilación nativa
(por ejemplo EAS Build o `npx expo run:android`), que hoy no forma parte del proyecto.

## Despliegue web (forma de uso principal)

La app se usa como web instalada en la pantalla de inicio (iPhone: Safari → Compartir → "Añadir a
pantalla de inicio"; Android: Chrome → menú → "Instalar app"/"Añadir a pantalla de inicio").

- Se publica sola en **GitHub Pages** con `.github/workflows/web.yml` en cada push a `main`
  (typecheck + tests + `npm run export:web`). URL: `https://alvarosr-dev.github.io/envios-27/`.
- La URL y la clave pública de Supabase son variables del repositorio
  (`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`), no secretos.
- La web vive bajo `/envios-27` (`experiments.baseUrl` en `app.json`); `404.html` es una copia de
  `index.html` para que funcionen las rutas internas al recargar.
- El OCR (tesseract.js) se sirve desde la propia web (`public/ocr`, copiado de `node_modules` por
  `scripts/copy-ocr-assets.mjs`): ninguna CDN externa. Solo se descarga al leer la primera captura.
- En web no hay copia offline de etiquetas: necesita conexión.

Para probar la build localmente: `npm run export:web` y servir `dist/` bajo `/envios-27/`.

## Estado y limitaciones conocidas (MVP)

- Hecho: acceso por usuario y contraseña (sin correo), admin que crea el espacio y aprueba cuentas,
  roles propietario/miembro,
  cuentas de venta, transportistas, catálogo con foto, alta desde archivo/galería/cámara o desde el
  catálogo, detección de duplicados por SHA-256, bandeja con búsqueda y filtros, vista de código a
  pantalla completa (brillo máximo y pantalla activa en móvil), marcar enviado con deshacer, reabrir,
  historial auditado, papelera (propietario), cola offline idempotente y caché de lectura, descarga
  de etiquetas para uso sin conexión y borrado local al cerrar sesión.
- Lectura automática de la captura de "Etiqueta digital" de Vinted: transportista, título del artículo,
  tipo de código y validez; si el título coincide con un producto del catálogo, se elige solo. El OCR
  se hace en el dispositivo (ML Kit / Apple Vision con `expo-text-extractor`; `tesseract.js` en web, que
  descarga una vez el modelo de español). En móvil requiere una development build o la app instalada:
  en Expo Go no hay OCR y los datos se rellenan a mano. El destinatario nunca se guarda.
- Pendiente (fase 2 según el plan): recibir archivos desde la hoja "Compartir" del sistema, notificaciones de fecha límite, exportación CSV, telemetría con
  consentimiento.
- En Android los PDF se abren con el visor del sistema (la WebView de Android no muestra PDF).
- Crear un producto nuevo en el catálogo requiere conexión. Sin red el envío se guarda igualmente con
  el nombre como instantánea.
- La caché de metadatos usa AsyncStorage (sin cifrar). Los tokens de sesión sí van a Keychain/Keystore.
- Probado contra Supabase real (web): usuarios sin correo, admin reservado, aprobación de acceso,
  espacio, alta con subida a Storage
  privado, URL firmada, marcar enviado con autoría y auditoría del servidor, y aislamiento (un no
  miembro no lee envíos, auditoría, perfiles ni archivos; un miembro no puede borrar; anon sin acceso).
  Las pruebas pgTAP de `supabase/tests` no se han ejecutado (requieren CLI + Docker). Falta probar en
  móviles reales (ver checklist).

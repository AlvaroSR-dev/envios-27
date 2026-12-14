# ADR 0001 — Stack y estructura del repositorio

Estado: aceptado · 2026-12-14

## Contexto
El plan pide Android e iOS con la misma experiencia, web opcional y una sola base de código.

## Decisión
- Expo SDK 58 + React Native 0.88 + TypeScript estricto + Expo Router (rutas en `apps/mobile/src/app`).
- TanStack Query para consultas y caché en memoria; zod para validación compartida.
- Una sola app Expo con límites lógicos en lugar de paquetes `packages/*` vacíos:
  - `src/domain`: tipos, reglas y validación **puras** (sin React Native), testeables con `node --test`.
  - `src/data`: contrato `Backend` y sus implementaciones; las pantallas no conocen Supabase.
  - `src/ui`: componentes.
- La UI no contiene reglas de permisos: consulta `domain/rules.permissions`, y la autoridad final es el backend.

## Consecuencias
Cuando llegue la web de escritorio (fase 3) se podrá extraer `domain` y `data` a paquetes sin reescribirlos.

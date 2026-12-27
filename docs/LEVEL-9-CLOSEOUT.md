# Nivel 9 — Cierre técnico

**Estado:** Fase 4 validada en PostgreSQL desechable; cierre técnico del nivel registrado.  
**Fecha de verificación:** 2026-12-27  
**Repositorio:** `EddyG12/FVDC`  
**Commit de `main` al cierre:** `c74bf91d26225dad23ca2d803e9df064a707e542`

## Alcance entregado

- API autenticada para crear y listar ejecuciones de workflows.
- RPC transaccional para crear workflow, run, tareas ordenadas, evento e idempotencia.
- Tablas de workflow, runs, tasks, events, approvals e idempotency con RLS.
- Restricción de privilegios directos y uso de RPC con comprobación explícita del usuario autenticado.
- Aprobaciones humanas separadas para guion, vídeo final y publicación.
- Corrección de la vigencia de las aprobaciones: la decisión más reciente es la que gobierna; un rechazo posterior invalida una aprobación anterior.
- Vinculación del vídeo aprobado con la versión exacta del guion que lo originó. Si esa versión deja de ser la última aprobada, la publicación queda bloqueada.
- Publicación sigue siendo solo un registro de aprobación; no se conecta ni publica en redes sociales.

## Verificaciones completadas

### PostgreSQL desechable

GitHub Actions ejecutó las migraciones FVDC en un servicio PostgreSQL 16 efímero, sin credenciales de Supabase y sin conexión al proyecto real `fvdc-test`.

- Run de verificación de PR #12: `52097573208` — **success**.
- Pasos completados: inicialización del contenedor, bootstrap del esquema Auth compatible, ejecución de ambas migraciones y verificación de esquema, grants, RLS, idempotencia y reglas de aprobación.
- La prueba de regresión detecta y valida el bloqueo cuando un guion previamente aprobado recibe un rechazo posterior.
- También valida que un rechazo posterior del vídeo bloquee la publicación y que un vídeo basado en una versión anterior del guion no pueda publicarse.

### API CI

- Run PR #12: `52097573153` — **success**.
- Run posterior a la integración en `main`: `52097744049` — **success**.
- Typecheck, pruebas unitarias/HTTP y build: correctos.

## Integración en GitHub

- PR #13 — corrección de la lógica de aprobaciones: fusionada en la rama de verificación.
- PR #12 — verificación de migraciones y seguridad PostgreSQL: fusionada en `main`.
- Commit de `main`: `c74bf91d26225dad23ca2d803e9df064a707e542`.

## Límites de lo demostrado

La ejecución desechable valida la sintaxis y ejecución de las migraciones y las aserciones incluidas en ese entorno de prueba. **No demuestra** que las migraciones se hayan aplicado en el proyecto Supabase real ni que Auth, persistencia, RPC y RLS estén funcionando allí.

Tampoco se ha implementado todavía un worker persistente, ejecución automática de tareas, generación con proveedores IA, almacenamiento multimedia, clientes web/Android o publicación social.

## Pendientes antes de producción

1. Revisar y autorizar por separado la aplicación de las migraciones en el Supabase dedicado a FVDC.
2. Verificar Auth real, persistencia, RPC, idempotencia y aislamiento entre usuarios contra ese proyecto.
3. Configurar protección de `main` y exigir revisiones/checks; la auditoría anterior encontró la rama sin protección. La lectura administrativa de protección no estuvo disponible en esta verificación.
4. Implementar worker persistente con claim/lease, reintentos, recuperación tras reinicio y transiciones seguras.
5. Implementar agentes y proveedores de voz/imagen/vídeo, con credenciales y costes aprobados por separado.
6. Construir clientes web y Android.
7. Añadir almacenamiento, revisión de artefactos, publicación y analítica, manteniendo aprobación humana obligatoria.

## Seguridad y cambios externos

Durante esta verificación, el SQL se ejecutó exclusivamente en el PostgreSQL temporal de GitHub Actions. No se aplicó SQL, no se modificaron datos ni configuración de Supabase, no se desplegó la API y no se conectaron proveedores externos.

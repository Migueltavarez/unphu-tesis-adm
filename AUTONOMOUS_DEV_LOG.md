# Registro de desarrollo autónomo

Rama `claude/project-thread-ucjcmw`, sobre los PR 1 y 2. Última actualización: 28 de diciembre de 2026.

## Estado de los módulos

"Completo" significa que tiene servidor, interfaz y prueba. Lo que falta está en [IMPLEMENTATION_BACKLOG.md](IMPLEMENTATION_BACKLOG.md).

| Módulo | Estado | Falta |
|---|---|---|
| Cuentas, sesiones y roles | Completo | Probar los correos con un SMTP real |
| Motor de estados | Completo | Reglas del reglamento (decisión D1) |
| Documentos y versiones | Completo | Probar con R2 real |
| Panel del estudiante | Completo | |
| Panel del asesor | Completo | |
| Coordinación y Dirección | Completo | |
| Registro, Cobros y Caja | Completo | Otros pagos (decisión D3) |
| Jurado y evaluador | Completo | Ponderación del reglamento (decisión D1) |
| Administración | Completo | Parámetros del proceso editables |
| Avisos y mensajes | Completo | |
| Agenda, reportes e indicadores | Completo | Excel con formato |
| Repositorio público | Completo | |
| Editor colaborativo | Ya existía; corregido y con imágenes | |
| Despliegue con Docker | Listo | Instalarlo en el VPS (`DESPLIEGUE.md`) |

## Qué se hizo

### 1. Motor de estados y documentos
- Tabla única de transiciones con responsable, motivo y requisitos (`backend/src/workflow/`). Todo cambio pasa por ella, en una transacción con historial y bitácora. Si dos personas deciden a la vez, la segunda recibe un aviso.
- Coordinación puede intervenir en un paso ajeno para destrabarlo. Administración puede corregir fuera de la tabla. Ambos casos quedan registrados.
- Documentos con versiones, revisión, comentarios, archivado en vez de borrado, comprobación del contenido real del archivo y permisos por rol y por tipo (`backend/src/documents/`, `backend/src/storage/`).
- Migración `20261228010000_workflow_documents`: solo agrega columnas y tablas.
- Avisos por estado para cada persona involucrada (`backend/src/notifications/`).

### 2. Seguridad
- Cambiar o recuperar la contraseña cierra las demás sesiones. Los enlaces son de un solo uso y se guardan con huella.
- El límite de intentos estaba declarado pero no se aplicaba. Ahora actúa por cuenta o por IP y correo.
- Errores de base de datos traducidos, cabeceras de seguridad, CSV protegido contra fórmulas y contenedores sin root.
- El token de acceso dura 30 minutos en vez de 7 días y se renueva solo. Con tokens de 4 segundos, el recorrido completo y el editor en vivo siguieron funcionando.
- Los avisos en vivo se vuelven a conectar cuando el servidor se reinicia; antes quedaban cortados hasta recargar.
- La redirección tras iniciar sesión solo acepta rutas propias.
- Una vez validada la elegibilidad, el estudiante ya no cambia su matrícula, carrera, créditos ni índice.
- Actualizados NestJS 11, Next 15.5, nodemailer, multer y tiptap. `npm audit` no encuentra avisos en las dependencias de producción del backend.

- `scripts/respaldo.sh` y `scripts/restaurar.sh` copian y recuperan la base y los archivos. Restaurar se niega si ya hay datos.

### 3. Seguimiento
- Agenda, línea de tiempo por trabajo, tiempo por etapa, carga de asesores y bandeja de documentos por revisar (`backend/src/insights/`).
- Usuarios y estudiantes se cargan por páginas. Registro puede ver solo los pendientes de validar.
- Listas con filtros, orden, exportación con los mismos filtros, recordatorio y cambio de estado en lote.
- Recordatorio de reuniones y defensas en las 48 horas previas, una sola vez.

- Reuniones: el estudiante pide una con tema y fecha, y el asesor la acepta, propone otra fecha o la rechaza con motivo. El asesor publica su horario semanal, que orienta pero no obliga. Dirección y Coordinación también las programan. Cancelar ya no borra la reunión. Migración `20261228020000_meeting_requests`: solo agrega columnas y un índice.

### 4. Interfaz
- Componentes compartidos en `frontend/src/components/ui/`: `DocumentsCard`, `WorkflowActions`, `WorkTimeline`, `AgendaList`, `PendingDocuments`, `ProcessInsights`, `WorksTable`, `DefenseDialog`, `Modal`.
- Los botones de decisión salen de `GET /thesis-works/:id/transitions`. La interfaz no repite las reglas.
- El estudiante ve su siguiente paso según la etapa y sus documentos, envía el anteproyecto y autoriza la publicación.
- Repositorio con búsqueda por título, autor, asesor, carrera, año y tipo. No muestra matrícula ni notas.
- Los reportes se imprimen o guardan como PDF desde el navegador.

### 5. Editor
- La exportación a Word mezclaba el orden de las subsecciones y perdía capítulos sin texto, formato de listas y enlaces.
- El editor no permitía insertar imágenes propias. Ahora se añaden con un botón o pegándolas, se reducen si son grandes y salen en el Word. Viajan dentro del contenido, con un máximo de unos 4 MB por sección. Las enlazadas desde otra web no se descargan: en su lugar queda una nota.
- Reordenar secciones fallaba siempre. Una sección devuelta no se podía reenviar sin editarla. Borrar una sección ya revisada eliminaba su historial.

## Pruebas

| Comprobación | Resultado |
|---|---|
| Unitarias del backend | 69 de 69 |
| Integración del backend, 9 suites | 274 de 274 |
| Tipos y ESLint, backend y frontend | Sin errores (2 avisos de hooks en el frontend) |
| Compilación, backend y frontend | Correcta |
| Interfaz en Chromium (`frontend/e2e/`), 18 pruebas | Correctas: una tesis del pago a la publicación con 6 roles, el menú de 9 roles a 375 px, las sesiones, la solicitud de una reunión , las imágenes del editor y el autoguardado |

Con Docker y Traefik delante, por HTTPS: 14 de 14 pruebas de interfaz, y copia y restauración con datos idénticos.

No se probó: correo real, R2 real y navegadores distintos de Chromium.

Las dos usan una base migrada y con los datos semilla, y la modifican: usa una desechable.

```bash
cd backend && npm run test:e2e
cd frontend && npm run e2e     # con ambos proyectos compilados
```

## Problemas encontrados y corregidos en el camino
- Las suites de integración dejaban datos que hacían fallar a las siguientes. En local, cada una usa su propia copia de la base.
- Las conversaciones desplazaban la página entera al cargar.
- Varios estados salían sin color porque Tailwind no leía `src/lib`.
- En equipos con tema oscuro, algunas pantallas quedaban ilegibles. La plataforma usa solo el tema claro.
- Un asesor podía cambiar el perfil de otro desde la API. Corregido y con prueba.
- El enlace de una reunión aceptaba direcciones que no eran web. Corregido y con prueba.
- El jurado veía el comprobante de pago del estudiante. Ya no.
- El asistente de redacción terminaba en blanco si el proveedor fallaba, y seguía generando con la página cerrada. Ahora avisa, se detiene y admite 10 solicitudes por minuto.
- Dos pausas del editor durante un guardado lento pedían la misma versión y una fallaba. Corregido y con prueba.
- El aviso de calificación registrada podía desaparecer antes de verse. Lo mostró la prueba de interfaz, que fallaba de vez en cuando.

## Decisiones
- **Los datos de ejemplo no se cargan en producción.** Sus contraseñas son públicas. La primera cuenta se crea con `create-admin.js` y una contraseña generada.
- **Nginx busca los servicios por nombre de contenedor.** En un servidor compartido, «backend» podría ser el de otra aplicación.
- **Node 22 en las imágenes y en la CI.** Node 20 ya no recibe correcciones de seguridad.
- **Sin R2, los archivos se guardan en disco.** Permite usar la plataforma mientras no se decida el alojamiento.
- **Nada se publica sin tres cosas:** resumen, trabajo final aprobado y autorización del autor. La descarga del PDF la activa Coordinación aparte.
- **La nota aprueba o rechaza por promedio del jurado, con mínimo 70.** Es la regla que ya existía. El reglamento pide otra (D1).
- **Decidir sobre el anteproyecto también marca su documento.** Así no hay que revisarlo dos veces.
- **No se tocó el alcance del editor en vivo ni del asistente de redacción.** Ya existían. El asistente no aprueba, rechaza ni califica.

## Discrepancias entre documentos
- El reglamento de 2024 y la plataforma difieren en asesores, autores, jurado, nota y publicación. Se conservó lo que hace el código hasta que se decida D1.
- Un informe de pruebas menciona pagos de defensa y graduación que no aparecen en otro lugar (D3).
- El título de la tesis dice "Facultad de Ingeniería" y el sitio de la universidad "Facultad de Ciencias y Tecnología". La portada exportada a Word usa ahora el nombre de la carrera.

## Dónde retomar
Todo está subido. La siguiente tarea está al principio del backlog.

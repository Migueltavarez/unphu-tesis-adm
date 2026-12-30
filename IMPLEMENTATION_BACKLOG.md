# Pendientes por prioridad

Actualizado: 28 de diciembre de 2026. El detalle de lo hecho está en [AUTONOMOUS_DEV_LOG.md](AUTONOMOUS_DEV_LOG.md).

## Siguiente tarea

**P2.4: unir los paneles de pagos** de Coordinación y Administración, que repiten código.

## Decisiones que no puede tomar el desarrollo

| # | Pregunta | Qué cambia |
|---|---|---|
| D1 | ¿Se adapta la plataforma al reglamento VCAC-200-REG-006? | Dos asesores, trabajos en pareja, jurado de tres, nota 70 % contenido y 30 % defensa, autorización de Registro, informe antiplagio, revisión de nota y publicación solo de trabajos con A. Hoy hay un asesor, un autor, jurado de tamaño libre y promedio simple. |
| D2 | Decidido el 28/12/2026: VPS propio, en `tesis.alt3dstudio.com` | Falta elegir la cuenta de correo saliente. Los archivos quedan en el disco del servidor. |
| D3 | ¿Hay más pagos que la inscripción (defensa, graduación)? | Un informe de pruebas los menciona, la especificación no. |
| D4 | ¿Coordinación puede publicar un trabajo si el autor no responde? | Hoy no: siempre hace falta su autorización. |

## P1: antes de usarla con personas reales

1. ~~Prueba de la interfaz en el CI.~~ Hecho: `frontend/e2e/`.
2. Prueba con SMTP y R2 reales. Solo se han probado con simulaciones, sin credenciales.
3. ~~Instalar en el VPS.~~ Hecho: https://tesis.alt3dstudio.com. Falta desplegar los cambios posteriores al commit `3719c56`.
4. Programar `scripts/respaldo.sh` en el servidor. Copia y restauración ya se probaron allí. Pospuesto por decisión del 28/12/2026; retomarlo antes de que entren personas reales.
5. Crear las carreras y las cuentas reales. El servidor no tiene datos de ejemplo.
6. ~~Reducir la vida del token de acceso.~~ Hecho: 30 minutos, con renovación automática.
7. Versiones de sección: cada pausa de 3 segundos guarda una versión completa como "Guardado manual". La tabla crecerá rápido y el historial pierde utilidad. Guardar el texto en cada pausa, pero la versión solo al pulsar Guardar.

## P2: mejora importante

1. ~~NestJS 11.~~ Hecho.
2. Periodos académicos con fechas de apertura y cierre.
3. ~~Horario del asesor y solicitud de reuniones.~~ Hecho. Queda avisar si dos reuniones del mismo asesor coinciden.
4. Unir los paneles de pagos de Coordinación y Administración, que repiten código.
5. ~~Paginación en usuarios y estudiantes.~~ Hecho.
6. ~~Imágenes en el editor y en la exportación a Word.~~ Hecho.
7. Exportación de los reportes a Excel con formato. Hoy hay CSV e impresión a PDF.

## P3: más adelante

1. Editar desde la interfaz los parámetros del proceso (días por etapa, tipos de proyecto).
2. Búsqueda global en el encabezado.
3. Revisión de accesibilidad con lector de pantalla.
4. Varias pestañas abiertas: cada una mantiene su conexión de avisos y el navegador limita a seis por servidor sin HTTP/2.
5. Actualizar zod en el frontend.
6. Inicio de sesión: bcryptjs ocupa el hilo principal y limita a unos 13 por segundo (medido en un contenedor de pruebas).

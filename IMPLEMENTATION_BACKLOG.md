# Pendientes por prioridad

Actualizado: 28 de diciembre de 2026. El detalle de lo hecho está en [AUTONOMOUS_DEV_LOG.md](AUTONOMOUS_DEV_LOG.md).

## Siguiente tarea

**P1.6: reducir la vida del token de acceso.** Hoy dura 7 días y vive en una cookie legible por la página. La interfaz ya lo renueva sola con el token de renovación, así que basta bajarlo a unos minutos y comprobar que el editor en vivo y los avisos sobreviven a una renovación.

## Decisiones que no puede tomar el desarrollo

| # | Pregunta | Qué cambia |
|---|---|---|
| D1 | ¿Se adapta la plataforma al reglamento VCAC-200-REG-006? | Dos asesores, trabajos en pareja, jurado de tres, nota 70 % contenido y 30 % defensa, autorización de Registro, informe antiplagio, revisión de nota y publicación solo de trabajos con A. Hoy hay un asesor, un autor, jurado de tamaño libre y promedio simple. |
| D2 | ¿Dónde se alojará? | Dominio, HTTPS, correo saliente, copias de seguridad y R2 o disco propio. |
| D3 | ¿Hay más pagos que la inscripción (defensa, graduación)? | Un informe de pruebas los menciona, la especificación no. |
| D4 | ¿Coordinación puede publicar un trabajo si el autor no responde? | Hoy no: siempre hace falta su autorización. |

## P1: antes de usarla con personas reales

1. ~~Prueba de la interfaz en el CI.~~ Hecho: `frontend/e2e/`.
2. Prueba con SMTP y R2 reales. Solo se han probado con simulaciones, sin credenciales.
3. Levantar el `docker-compose.yml` completo. Los cambios de esta rama en Docker no se han ejecutado porque el entorno no tiene Docker.
4. Copia de seguridad y restauración de la base y de `UPLOAD_DIR`, con una restauración de prueba.
5. Cambiar las cuentas de ejemplo por cuentas reales.
6. Reducir la vida del token de acceso (arriba).

## P2: mejora importante

1. NestJS 11: cierra los avisos de seguridad restantes en dependencias transitivas del backend.
2. Periodos académicos con fechas de apertura y cierre.
3. Disponibilidad del asesor y propuesta de horarios para reuniones. Dirección tampoco puede crear reuniones.
4. Unir los paneles de pagos de Coordinación y Administración, que repiten código.
5. Paginación en usuarios y estudiantes: hoy se cargan completos.
6. Incluir en la exportación a Word las imágenes del documento. Hoy queda una nota en su lugar.
7. Exportación de los reportes a Excel con formato. Hoy hay CSV e impresión a PDF.

## P3: más adelante

1. Editar desde la interfaz los parámetros del proceso (días por etapa, tipos de proyecto).
2. Búsqueda global en el encabezado.
3. Revisión de accesibilidad con lector de pantalla.
4. Varias pestañas abiertas: cada una mantiene su conexión de avisos y el navegador limita a seis por servidor sin HTTP/2.
5. Actualizar zod en el frontend.

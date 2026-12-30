# Despliegue en un servidor compartido con Traefik

La plataforma corre en su propia red de Docker y no publica puertos. Traefik, que ya atiende el 80 y el 443 del servidor, entra por la red `proxy` y solo ve el Nginx de la plataforma.

## Primera instalación

1. Crea un registro DNS **A** del dominio hacia la IP del servidor.
2. Descarga el código en una carpeta propia:

   ```bash
   git clone https://github.com/migueltavarez/unphu-tesis-adm.git /opt/tesis
   cd /opt/tesis
   ```

3. Genera la configuración. Los secretos se crean en el servidor y no salen de él:

   ```bash
   umask 077
   cat > .env <<EOF
   COMPOSE_FILE=docker-compose.yml:docker-compose.vps.yml
   TESIS_DOMAIN=tesis.alt3dstudio.com
   TESIS_PUBLICAR=false
   TRAEFIK_ENTRYPOINT=websecure
   TRAEFIK_CERTRESOLVER=nombre-del-resolver
   POSTGRES_PASSWORD=$(openssl rand -hex 24)
   EOF
   cat > backend/.env <<EOF
   JWT_SECRET=$(openssl rand -hex 32)
   JWT_REFRESH_SECRET=$(openssl rand -hex 32)
   EOF
   ```

   `TRAEFIK_ENTRYPOINT`, `TRAEFIK_CERTRESOLVER` y `TRAEFIK_ENTRYPOINT_HTTP` (por defecto `web`, para redirigir a HTTPS) son los mismos que usan las demás aplicaciones del servidor (`docker inspect` de cualquiera de ellas muestra sus etiquetas). `COMPOSE_FILE` hace que todos los comandos, incluidos los de respaldo, usen la configuración correcta.

4. Construye e inicia:

   ```bash
   docker compose up -d --build --wait
   ```

5. Crea la primera cuenta. La contraseña temporal aparece una sola vez:

   ```bash
   docker compose exec backend node dist-seed/create-admin.js correo nombre apellido
   ```

6. Cuando el DNS responda, cambia `TESIS_PUBLICAR=true` y ejecuta `docker compose up -d`. Traefik pide el certificado.
7. Entra, cambia la contraseña y crea las carreras y las demás cuentas desde Administración.

No cargues `seed.js` en una instalación real: sus cuentas tienen contraseñas públicas, y en producción el script se niega a correr.

## Correo

Sin SMTP los avisos solo aparecen dentro de la plataforma y no salen los correos de verificación ni de recuperación de contraseña. Añade `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `EMAIL_FROM` a `backend/.env` y ejecuta `docker compose up -d`.

## Actualizar

```bash
scripts/respaldo.sh /opt/tesis-respaldos
git pull
docker compose up -d --build --wait   # aplica las migraciones al iniciar
```

## Copias

`scripts/respaldo.sh /opt/tesis-respaldos` guarda la base y los archivos subidos. Conviene programarlo a diario con `cron` y llevar las copias fuera del servidor. Para recuperar una, `scripts/restaurar.sh` exige una instalación vacía.

## Comprobar

```bash
docker compose ps                       # los servicios, "healthy"
docker compose logs --tail 50 backend
curl -I https://tesis.alt3dstudio.com/
```

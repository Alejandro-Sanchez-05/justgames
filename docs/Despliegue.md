# Guía de despliegue (Neon + Render)

Tiempo estimado: 20 a 30 minutos. Necesitas el repositorio en GitHub, una cuenta de Neon y una de Render (ambas gratis; puedes entrar con GitHub).

## 1. Subir el código a GitHub
En la carpeta del proyecto (la que contiene `frontend`, `backend` y `render.yaml`):
```
git init
git add .
git commit -m "Proyecto Just Games"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/justgames.git
git push -u origin main
```
Comprueba en GitHub que **no** aparece ningún archivo `.env`.

## 2. Crear la base de datos en Neon
1. En neon.com crea un proyecto (nombre: `justgames`).
2. En el panel pulsa **Connect** y copia la **connection string** (empieza con `postgresql://` y termina con `sslmode=require`).
3. Crea las tablas y los datos de ejemplo desde tu computadora, en la carpeta `backend`:
   ```
   npm install
   ```
   PowerShell:
   ```
   $env:DATABASE_URL="PEGA_AQUI_LA_CONNECTION_STRING"
   npm run db:setup
   ```
   Debe responder: `Database ready: tables created, 9 sample threads and 5 sample listings loaded.`

## 3. Crear el servicio en Render
1. En render.com: **New +** > **Blueprint**, elige tu repositorio `justgames`. Render lee `render.yaml`.
2. Cuando pida `DATABASE_URL`, pega la connection string de Neon. `JWT_SECRET` se genera solo.
3. Pulsa **Apply** y espera a que termine el despliegue (unos minutos).
4. Tu dirección pública será `https://justgames.onrender.com` (o con un sufijo si el nombre está ocupado).

## 4. Comprobar
- `https://TU-URL/api/health` debe mostrar `{"ok":true,"db":"postgres"}`.
- Abre la URL, crea una cuenta, publica algo y recarga: debe seguir ahí.

## Notas importantes
- **Suspensión:** el plan gratuito de Render apaga el servicio tras 15 minutos sin visitas y tarda cerca de un minuto en despertar. Abre la URL unos minutos antes de una demostración o evaluación.
- **Base de datos:** Neon suspende el cómputo tras 5 minutos de inactividad; la primera consulta tarda un poco más, pero los datos no se pierden.
- **Hacerte moderador o administrador:** en el editor SQL de Neon ejecuta `UPDATE users SET role = 'admin' WHERE username = 'TuUsuario';`

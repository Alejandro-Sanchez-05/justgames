# Just Games

Plataforma web full-stack para una comunidad de videojuegos: foro estilo Reddit con votos, publicaciones anónimas con identificador de seguimiento,
compra/venta de juegos, perfiles, reportes y moderación. Proyecto final del curso de desarrollo full-stack.

**Aplicación desplegada:** _(pega aquí la URL pública de Render)_

## Estructura

```
/frontend   HTML5, CSS3 y JavaScript (sitio responsivo, consume la API REST)
/backend    Node.js + Express + PostgreSQL, autenticación con JWT
  src/        código del servidor (rutas, autenticación, acceso a datos)
  db/         schema.sql (creación de tablas), datos de ejemplo y script de instalación
  test/       pruebas funcionales automáticas
/docs       documentación del proyecto
render.yaml configuración de despliegue en Render
```

## Ejecutar en local

Requisitos: Node.js 20 o superior y una base de datos PostgreSQL (local o gratuita en Neon).

```bash
cd backend
npm install
cp .env.example .env          # en Windows: copy .env.example .env  (y rellena DATABASE_URL y JWT_SECRET)
npm run db:setup              # crea las tablas y carga los datos de ejemplo
npm start                     # http://localhost:3000
```

El servidor también sirve el sitio web, así que todo está en una sola dirección. `npm run db:setup` borra y recrea las tablas: úsalo solo en una base nueva.

## Pruebas

```bash
TEST_DATABASE_URL=postgres://usuario:clave@localhost:5432/justgames_test npm test
```

Las pruebas reinician las tablas de esa base, así que usa una base de pruebas vacía, nunca la real.

## Despliegue

Base de datos en [Neon](https://neon.com) y servidor en [Render](https://render.com). Pasos completos en `docs/Despliegue.md`.

## Moderadores

El rol de cada usuario se guarda en la columna `users.role` (`user`, `moderator`, `admin`). No existe forma de elegirlo al registrarse; se asigna manualmente:

```sql
UPDATE users SET role = 'moderator' WHERE username = 'NombreDeUsuario';
```

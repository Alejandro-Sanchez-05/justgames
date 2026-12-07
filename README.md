# Just Games

Full-stack web platform for a video game community: a Reddit-style forum with votes, anonymous posting with a tracking identifier,
buying and selling games, profiles, reports and moderation. Final project for the full-stack development course.

**Deployed application:** https://justgames-d0d3.onrender.com

## Structure

```
/frontend   HTML5, CSS3 and JavaScript (responsive site, consumes the REST API)
/backend    Node.js + Express + PostgreSQL, JWT authentication
  src/        server code (routes, authentication, data access)
  db/         schema.sql (table creation), sample data and setup script
  test/       automated functional tests
/docs       project documentation
render.yaml deployment configuration for Render
```

## Run locally

Requirements: Node.js 20 or higher and a PostgreSQL database (local, or free on Neon).

```bash
cd backend
npm install
cp .env.example .env          # on Windows: copy .env.example .env  (then fill in DATABASE_URL and JWT_SECRET)
npm run db:setup              # creates the tables and loads the sample data
npm start                     # http://localhost:3000
```

The server also serves the website, so everything lives at a single address. `npm run db:setup` drops and recreates the tables: use it only on a fresh database.

## Tests

```bash
TEST_DATABASE_URL=postgres://user:password@localhost:5432/justgames_test npm test
```

The tests reset the tables of that database, so use an empty test database, never the real one.

## Deployment

Database on [Neon](https://neon.com) and server on [Render](https://render.com). Full steps in `docs/Despliegue.md`.

## Moderators

Each user's role is stored in the `users.role` column (`user`, `moderator`, `admin`). There is no way to choose it when signing up; it is assigned manually:

```sql
UPDATE users SET role = 'moderator' WHERE username = 'Username';
```

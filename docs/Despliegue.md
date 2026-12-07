# Deployment guide (Neon + Render)

Estimated time: 20 to 30 minutes. You need the repository on GitHub, a Neon account and a Render account (both free; you can sign in with GitHub).

## 1. Push the code to GitHub
In the project folder (the one containing `frontend`, `backend` and `render.yaml`):
```
git init
git add .
git commit -m "Just Games project"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/justgames.git
git push -u origin main
```
Check on GitHub that **no** `.env` file appears.

## 2. Create the database on Neon
1. On neon.com create a project (name: `justgames`).
2. In the dashboard click **Connect** and copy the **connection string** (it starts with `postgresql://` and ends with `sslmode=require`).
3. Create the tables and sample data from your computer, in the `backend` folder:
   ```
   npm install
   ```
   PowerShell:
   ```
   $env:DATABASE_URL="PASTE_THE_CONNECTION_STRING_HERE"
   npm run db:setup
   ```
   It should answer: `Database ready: tables created, 9 sample threads and 5 sample listings loaded.`

## 3. Create the service on Render
1. On render.com: **New +** > **Blueprint**, choose your `justgames` repository. Render reads `render.yaml`.
2. When it asks for `DATABASE_URL`, paste the Neon connection string. `JWT_SECRET` is generated automatically.
3. Click **Apply** and wait for the deployment to finish (a few minutes).
4. Your public address will be `https://justgames.onrender.com` (or with a suffix if the name is taken).

## 4. Verify
- `https://YOUR-URL/api/health` should show `{"ok":true,"db":"postgres"}`.
- Open the URL, create an account, post something and reload: it should still be there.

## Important notes
- **Sleeping:** Render's free plan shuts the service down after 15 minutes without visits and takes about a minute to wake up. Open the URL a few minutes before a demo or evaluation.
- **Database:** Neon suspends compute after 5 minutes of inactivity; the first query takes a little longer, but no data is lost.
- **Making yourself a moderator or administrator:** in Neon's SQL editor run `UPDATE users SET role = 'admin' WHERE username = 'YourUsername';`

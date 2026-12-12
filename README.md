<img src="web/public/logo.svg" alt="NIAT Advanced Tech Club" width="120">

# 5.0 Lab inventory

Stock, packets, QR labels, student issues, returns and projects for the 5.0 Lab, NIAT x CDU. It is a web app that installs on phones and laptops.

## Run it on your computer

You need Node 22 or newer and PostgreSQL 17. You do not need a Supabase account for this.

1. `npm ci`
2. Copy `server/.env.example` to `server/.env` and put any text in `SUPABASE_SERVICE_ROLE_KEY`.
3. `npm run dev` starts a private database, a local sign-in service, the API and the web app.
4. In a second terminal: `npm run db:seed -w server` for the component categories, then `npm run db:demo -w server` for sample data.
5. Open http://localhost:5173. The sample logins are listed at the top of `server/prisma/seed-demo.ts`.

The private database lives in `.devdata/` and uses port 54329, so it does not touch a PostgreSQL you already run. `npm run db:down` stops it. Never run `db:demo` against the real lab database.

| Command | What it does |
|---|---|
| `npm test` | Runs the stock and permission tests against a real PostgreSQL |
| `npm run typecheck` | Checks types in both packages |
| `npm run build` | Builds the API and the web app for production |

## Put it online

Settle the web address first. It is printed inside every QR label as `APP_URL`, so changing it later means old labels open the old address. Scanning inside the app keeps working either way.

### 1. Supabase (database and sign-in)

1. Create a project in a region near the lab.
2. Under **Authentication > Sign In / Providers**, turn off new sign-ups. Accounts are made inside the app.
3. Under **Authentication > URL Configuration**, set the Site URL to your web address and add `https://your-web-address/**` as a redirect URL. Password reset needs this.
4. Set up your own SMTP server under **Authentication > Emails**. The built-in sender only suits testing.
5. From **Connect**, copy the **Session pooler** address. Render cannot reach the direct address without IPv6.

### 2. Render (API)

Push this folder to a Git repository, then choose **New > Blueprint** in Render. It reads `render.yaml` and asks for:

| Variable | Value |
|---|---|
| `DATABASE_URL` | Session pooler address, ending in `?uselibpqcompat=true&sslmode=require` |
| `DIRECT_URL` | The same address, ending in `?sslmode=require` |
| `SUPABASE_URL` | `https://your-project.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key from Supabase. Keep it on the server only |
| `APP_URL` | Your web address |
| `CORS_ORIGINS` | Your web address |

Database migrations run each time the API starts. On the free plan the API sleeps when idle, so the first request after a break is slow.

### 3. Vercel (web app)

Import the same repository, set **Root Directory** to `web`, and add `VITE_API_URL` (the Render address), `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

### 4. First Super Admin

On your computer, point `server/.env` at the live project and run these once. Then put the local values back.

```powershell
npm run db:seed -w server
$env:ADMIN_EMAIL='you@example.com'; $env:ADMIN_NAME='Your Name'; $env:ADMIN_PASSWORD='a long password'; npm run admin:create -w server
```

Sign in, add coordinators under **Users**, then import students from a CSV file.

### 5. Before the lab relies on it

- Issue and return one real packet from a phone.
- Print one label sheet at 100% scale and scan it.
- Check that your Supabase plan includes backups. If not, export the database regularly.

## How stock stays correct

- Every movement is a row in `inventory_transactions`, and rows cannot be edited or deleted. A database trigger updates the packet from that row. Nothing else can change a packet's figures.
- The database refuses any state where available + with students + consumed + damaged + lost differs from the total, or where a figure is negative.
- Issues and returns lock the packet first, so two people cannot take the last unit. A retried request is recorded once.
- Nothing is saved while offline and nothing is queued, so an old phone cannot overwrite newer stock.

## Who can do what

| | Super Admin | Lab Coordinator | Student |
|---|---|---|---|
| Issue, return, record damage or loss | Yes | Yes | No |
| Correct a count | Yes | Asks a Super Admin | No |
| Add components, packets, boxes | Yes | If allowed on their account | No |
| Create and edit projects | Yes | Yes | No |
| Add or import students, manage users, audit log | Yes | No | No |
| View | Everything | All lab records | Their own projects and components |

Components can be issued only to a member of a project that is approved, in progress or testing. A packet can be deleted only while nothing has moved, and the deletion itself is recorded.

## Motion

The animation lives in `web/src/iot.css` and `web/src/components/iot.tsx`. It turns off for anyone whose device is set to reduce motion.

## Known dependency advisories

`npm audit` reports issues inside `exceljs`, the Prisma command line and the Workbox build tools that have no compatible fix yet. The app only writes Excel files and never opens uploaded ones. Check again when you update packages.

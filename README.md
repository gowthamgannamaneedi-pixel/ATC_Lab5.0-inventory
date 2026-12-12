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
2. Under **Authentication > Sign In / Providers**, turn off new sign-ups. The Super Admin makes accounts inside the app, and they work at once with no email code.
3. Under **Authentication > URL Configuration**, set the Site URL to your web address and add `https://your-web-address/**` as a redirect URL. The Forgot password link needs this.
4. Optional: set up your own SMTP server under **Authentication > Emails**. Only the Forgot password email uses it. Without it, the Super Admin sets new passwords under **Users**.
5. From **Connect**, copy the **Session pooler** address. Render cannot reach the direct address without IPv6.

### 2. Render (API)

Push this folder to a Git repository, then choose **New > Blueprint** in Render. It reads `render.yaml` and asks for:

| Variable | Value |
|---|---|
| `DATABASE_URL` | The Session pooler address, with your database password in place of `[YOUR-PASSWORD]` |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret key from Supabase. Keep it on the server only |

The Supabase address and the web address are already in `render.yaml` (`SUPABASE_URL`, `APP_URL`, `CORS_ORIGINS`). Change them there if yours differ.

Database migrations run each time the API starts. On the free plan the API sleeps when idle, so the first request after a break is slow.

### 3. Vercel (web app)

Import the same repository, set **Root Directory** to `web`, and deploy. The Render address and the Supabase publishable key are in `web/.env.production`. Both are public. Change them there if yours differ.

Some networks in India do not resolve `supabase.co`. The web app therefore sends sign-in to its own address, and `web/vercel.json` forwards it to Supabase. If you change Supabase project, update the address there and in `render.yaml`.

### 4. The Super Admin

Do this after Render has deployed, because that creates the tables.

1. In Supabase, open **Authentication > Users > Add user > Create new user**. Enter the email and a password of at least 10 characters, and tick **Auto Confirm User**.
2. Open the **SQL Editor**, paste [`server/setup/first-admin.sql`](server/setup/first-admin.sql), put in the same email and a name, and run it. It also adds the component categories.

The app has exactly one Super Admin, and the database refuses a second. To hand the role to someone else, fill in `server/.env.live` from `server/.env.example`, set `$env:ADMIN_REPLACE='yes'` and run `npm run live:setup -w server`. The previous Super Admin becomes a coordinator. Delete `server/.env.live` afterwards.

Sign in, add coordinators under **Users**, then import students from a CSV file. Give each person their email and password yourself.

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
| Correct a count | Yes | Asks the Super Admin | No |
| Add components, packets, boxes | Yes | If allowed on their account | No |
| Create and edit projects | Yes | Yes | No |
| Add or import students, manage users, audit log | Yes | No | No |
| View | Everything | All lab records | Their own projects and components |

Components can be issued only to a member of a project that is approved, in progress or testing. A packet can be deleted only while nothing has moved, and the deletion itself is recorded.

## Motion

The animation lives in `web/src/iot.css` and `web/src/components/iot.tsx`. It turns off for anyone whose device is set to reduce motion.

## Known dependency advisories

`npm audit` reports issues inside `exceljs`, the Prisma command line and the Workbox build tools that have no compatible fix yet. The app only writes Excel files and never opens uploaded ones. Check again when you update packages.

## Keeping the free server awake

`server/scripts/keep-awake.sql` sets a timer in Supabase that opens the server's `/health` page every 5 minutes, from 4:30 am to 12:30 am India time. Render shares 750 free hours a month between all services in the account and suspends them all when the hours run out, so the server rests at night. Do not make it 24 hours unless this is the only service.

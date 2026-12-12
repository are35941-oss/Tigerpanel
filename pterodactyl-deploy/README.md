# TigerCloud Panel — Pterodactyl Deployment Bundle (Ubuntu 22.04 / 24.04)

This folder contains the production installer script and Laravel/React patch files to deploy the official `pterodactyl/panel` rebranded as **TigerCloud Panel** in `/var/www/tigercloud` with public registration at `/auth/register` and automatic first-user Owner (`root_admin = true`) promotion.

## Files Included

- `install-tigercloud-pterodactyl.sh` — Automated Ubuntu 22.04/24.04 setup script (PHP 8.3-FPM, MariaDB, Redis, Composer, Node 20 + Yarn, Nginx, systemd queue worker, cron, optional Certbot SSL).
- `patches/app/Http/Controllers/Auth/RegisterController.php` — Laravel registration controller using a database transaction and row lock (`User::query()->lockForUpdate()->count() === 0`) to assign `root_admin = true` to the first registered user and `false` to all subsequent users.
- `patches/routes/auth.php` — Enables `GET/POST /auth/register` and `GET /auth/register/status` with `recaptcha` and `throttle:authentication` middleware.
- `patches/resources/scripts/api/auth/register.ts` — Axios CSRF + registration API client.
- `patches/resources/scripts/components/auth/RegisterContainer.tsx` — Native Pterodactyl-styled Formik + Yup registration view with First-User Owner setup notice.
- `patches/resources/scripts/routers/AuthenticationRouter.tsx` — Wires `/auth/register` into Pterodactyl's auth router.
- `patches/resources/scripts/components/auth/LoginContainer.tsx` — Adds the TigerCloud Panel title and `Create an account` link to `/auth/register`.

## Quick Deployment on Ubuntu 22.04 / 24.04

Upload the `pterodactyl-deploy/` directory to your VPS, then run:

```bash
cd pterodactyl-deploy
chmod +x install-tigercloud-pterodactyl.sh

# HTTP install:
sudo ./install-tigercloud-pterodactyl.sh --domain panel.yourdomain.com

# HTTPS install (with automatic Let's Encrypt certificate):
sudo ./install-tigercloud-pterodactyl.sh \
  --domain panel.yourdomain.com \
  --email admin@yourdomain.com \
  --ssl
```

Once finished, open `https://panel.yourdomain.com/auth/register` to register the first account and claim Root Admin (Owner) privileges.

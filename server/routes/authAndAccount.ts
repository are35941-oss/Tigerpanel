import bcrypt from 'bcryptjs';
import { Router } from 'express';
import QRCode from 'qrcode';
import speakeasy from 'speakeasy';
import { db, DbServer, DbUser, getPanelSetting, registerUserTransaction, toPublicUser } from '../db';
import type { AuthedRequest } from '../middleware';
import type { ServerRuntimeManager } from '../runtime';
import {
  generateClientApiKey,
  validateEmail,
  validatePassword,
  validateTheme,
  validateUsername,
} from '../security';

export function createAuthAndAccountRouter(
  runtime: ServerRuntimeManager,
  auth: {
    signToken: (user: DbUser) => string;
    requireAuth: (req: AuthedRequest, res: import('express').Response, next: import('express').NextFunction) => void;
  }
) {
  const router = Router();

  // =========================================================================
  // AUTH ROUTES
  // =========================================================================

  router.get('/auth/status', (_req, res) => {
    try {
      const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
      const regSetting = getPanelSetting('registration_enabled');
      const registrationEnabled = row.count === 0 ? true : regSetting !== 'false';
      const panelName = getPanelSetting('panel_name') || 'TigerCloud Panel';
      const panelLogoUrl = getPanelSetting('panel_logo_url') || '';
      const defaultTheme = validateTheme(getPanelSetting('default_theme')) ?? 'cyber';
      res.json({
        hasUsers: row.count > 0,
        requiresFirstOwner: row.count === 0,
        registrationEnabled,
        panelName,
        panelLogoUrl,
        defaultTheme,
      });
    } catch {
      res.status(500).json({ error: 'Unable to read panel authentication status.' });
    }
  });

  router.post('/auth/register', async (req, res) => {
    try {
      const { count } = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
      const regSetting = getPanelSetting('registration_enabled');
      if (count > 0 && regSetting === 'false') {
        return res.status(403).json({
          error: 'Public registration is currently disabled by the panel administrator.',
        });
      }

      const username = String(req.body?.username ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const password = String(req.body?.password ?? '');

      const uErr = validateUsername(username);
      if (uErr) return res.status(400).json({ error: uErr });
      const eErr = validateEmail(email);
      if (eErr) return res.status(400).json({ error: eErr });
      const pErr = validatePassword(password);
      if (pErr) return res.status(400).json({ error: pErr });

      const existing = db
        .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
        .get(username, email);
      if (existing) {
        return res.status(409).json({ error: 'An account with that username or email already exists.' });
      }

      const passwordHash = await bcrypt.hash(password, 12);
      const user = registerUserTransaction(username, email, passwordHash);
      const defaultTheme = validateTheme(getPanelSetting('default_theme')) ?? 'cyber';
      if (defaultTheme !== 'cyber') {
        db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(defaultTheme, user.id);
        user.theme = defaultTheme;
      }

      const ownedServers = db.prepare('SELECT * FROM servers WHERE owner_id = ?').all(user.id) as DbServer[];
      for (const s of ownedServers) {
        runtime.ensureState(s);
      }

      const token = auth.signToken(user);
      return res.status(201).json({ token, user: toPublicUser(user) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('UNIQUE')) {
        return res.status(409).json({ error: 'Username or email is already registered.' });
      }
      return res.status(500).json({ error: 'Unable to complete registration.' });
    }
  });

  router.post('/auth/login', async (req, res) => {
    try {
      const identifier = String(req.body?.identifier ?? req.body?.email ?? '').trim();
      const password = String(req.body?.password ?? '');
      const totpCode = String(req.body?.totp_code ?? '').trim();

      if (!identifier || !password) {
        return res.status(400).json({ error: 'Email or username and password are required.' });
      }

      const user = db
        .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
        .get(identifier.toLowerCase(), identifier) as DbUser | undefined;

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      const valid = await bcrypt.compare(password, user.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Invalid credentials.' });
      }

      // Enforce TOTP 2FA if enabled on this account
      if (user.totp_enabled && user.totp_secret) {
        if (!totpCode) {
          return res.status(200).json({
            requires2FA: true,
            message: 'Two-factor authentication code required.',
          });
        }
        const verified = speakeasy.totp.verify({
          secret: user.totp_secret,
          encoding: 'base32',
          token: totpCode.replace(/\s+/g, ''),
          window: 1,
        });
        if (!verified) {
          return res.status(401).json({ error: 'Invalid two-factor authentication code.' });
        }
      }

      const token = auth.signToken(user);
      return res.json({ token, user: toPublicUser(user) });
    } catch {
      return res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  router.get('/auth/me', auth.requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: toPublicUser(req.user!) });
  });

  // =========================================================================
  // ACCOUNT SETTINGS, THEME, 2FA (TOTP), & CLIENT API KEYS
  // =========================================================================

  router.patch('/account/theme', auth.requireAuth, (req: AuthedRequest, res) => {
    try {
      const theme = validateTheme(req.body?.theme);
      if (!theme) {
        return res.status(400).json({ error: 'Invalid theme selected.' });
      }
      db.prepare('UPDATE users SET theme = ? WHERE id = ?').run(theme, req.user!.id);
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as DbUser;
      return res.json({ user: toPublicUser(updated), theme });
    } catch {
      return res.status(500).json({ error: 'Unable to update theme preference.' });
    }
  });

  router.patch('/account/email', auth.requireAuth, async (req: AuthedRequest, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const currentPassword = String(req.body?.current_password ?? '');

    const eErr = validateEmail(email);
    if (eErr) return res.status(400).json({ error: eErr });

    const valid = await bcrypt.compare(currentPassword, req.user!.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    try {
      db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, req.user!.id);
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as DbUser;
      return res.json({ user: toPublicUser(updated) });
    } catch {
      return res.status(409).json({ error: 'That email address is already in use.' });
    }
  });

  router.patch('/account/password', auth.requireAuth, async (req: AuthedRequest, res) => {
    try {
      const currentPassword = String(req.body?.current_password ?? '');
      const newPassword = String(req.body?.new_password ?? '');

      const valid = await bcrypt.compare(currentPassword, req.user!.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Current password is incorrect.' });
      }
      const pErr = validatePassword(newPassword);
      if (pErr) return res.status(400).json({ error: pErr });

      const hash = await bcrypt.hash(newPassword, 12);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, req.user!.id);
      return res.json({ message: 'Password updated successfully.' });
    } catch {
      return res.status(500).json({ error: 'Unable to update password right now.' });
    }
  });

  router.post('/account/2fa/setup', auth.requireAuth, async (req: AuthedRequest, res) => {
    try {
      const secret = speakeasy.generateSecret({
        name: `TigerCloud Panel (${req.user!.email})`,
        issuer: 'TigerCloud Panel',
        length: 20,
      });

      db.prepare('UPDATE users SET totp_temp_secret = ? WHERE id = ?').run(secret.base32, req.user!.id);
      const qrDataUrl = await QRCode.toDataURL(secret.otpauth_url ?? '');

      return res.json({
        secret: secret.base32,
        otpauthUrl: secret.otpauth_url,
        qrDataUrl,
      });
    } catch {
      return res.status(500).json({ error: 'Unable to initialize 2FA setup.' });
    }
  });

  router.post('/account/2fa/enable', auth.requireAuth, (req: AuthedRequest, res) => {
    try {
      const code = String(req.body?.code ?? '').replace(/\s+/g, '');
      const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as DbUser;

      if (!fresh?.totp_temp_secret) {
        return res.status(400).json({ error: 'Initiate 2FA setup first to generate a secret.' });
      }

      const ok = speakeasy.totp.verify({
        secret: fresh.totp_temp_secret,
        encoding: 'base32',
        token: code,
        window: 2,
      });
      if (!ok) {
        return res.status(400).json({ error: 'Invalid 6-digit verification code. Check your authenticator app.' });
      }

      db.prepare('UPDATE users SET totp_enabled = 1, totp_secret = ?, totp_temp_secret = NULL WHERE id = ?').run(
        fresh.totp_temp_secret,
        fresh.id
      );
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(fresh.id) as DbUser;
      return res.json({ user: toPublicUser(updated), message: 'Two-factor authentication enabled.' });
    } catch {
      return res.status(500).json({ error: 'Unable to verify two-factor authentication code.' });
    }
  });

  router.post('/account/2fa/disable', auth.requireAuth, async (req: AuthedRequest, res) => {
    try {
      const password = String(req.body?.password ?? '');
      const valid = await bcrypt.compare(password, req.user!.password_hash);
      if (!valid) {
        return res.status(401).json({ error: 'Password is incorrect.' });
      }

      db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_temp_secret = NULL WHERE id = ?').run(
        req.user!.id
      );
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as DbUser;
      return res.json({ user: toPublicUser(updated), message: 'Two-factor authentication disabled.' });
    } catch {
      return res.status(500).json({ error: 'Unable to disable two-factor authentication.' });
    }
  });

  router.get('/account/api-keys', auth.requireAuth, (req: AuthedRequest, res) => {
    try {
      const keys = db
        .prepare(
          `SELECT id, identifier, description, allowed_ips, last_used_at, created_at
           FROM api_keys
           WHERE user_id = ?
           ORDER BY id DESC`
        )
        .all(req.user!.id);
      return res.json({ keys });
    } catch {
      return res.status(500).json({ error: 'Unable to load API keys.' });
    }
  });

  router.post('/account/api-keys', auth.requireAuth, (req: AuthedRequest, res) => {
    try {
      const description = String(req.body?.description ?? '').trim();
      const allowedIps = String(req.body?.allowed_ips ?? '').trim().slice(0, 240);

      if (description.length < 2 || description.length > 80) {
        return res.status(400).json({ error: 'Description must be between 2 and 80 characters.' });
      }

      const { fullKey, identifier, keyHash } = generateClientApiKey();
      const result = db
        .prepare(
          `INSERT INTO api_keys (user_id, identifier, key_hash, description, allowed_ips)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(req.user!.id, identifier, keyHash, description, allowedIps);

      const created = db
        .prepare('SELECT id, identifier, description, allowed_ips, last_used_at, created_at FROM api_keys WHERE id = ?')
        .get(Number(result.lastInsertRowid));

      return res.status(201).json({
        apiKey: created,
        plainTextToken: fullKey,
      });
    } catch {
      return res.status(500).json({ error: 'Unable to generate API key.' });
    }
  });

  router.delete('/account/api-keys/:keyId', auth.requireAuth, (req: AuthedRequest, res) => {
    try {
      const keyId = Number(req.params.keyId);
      if (!Number.isInteger(keyId)) return res.status(400).json({ error: 'Invalid API key ID.' });

      const info = db.prepare('DELETE FROM api_keys WHERE id = ? AND user_id = ?').run(keyId, req.user!.id);
      if (info.changes === 0) return res.status(404).json({ error: 'API key not found.' });
      return res.json({ deletedId: keyId });
    } catch {
      return res.status(500).json({ error: 'Unable to delete API key.' });
    }
  });

  return router;
}

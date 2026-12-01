'use strict';

const express = require('express');
const bcrypt  = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const users = require('../db/userStore');
const { signToken } = require('./jwt');

const router = express.Router();

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { username, password, email } = req.body;

    if (!username || !password)
      return res.status(400).json({ error: 'USERNAME_AND_PASSWORD_REQUIRED' });
    if (username.length < 3 || username.length > 30)
      return res.status(400).json({ error: 'USERNAME_3_TO_30_CHARS' });
    if (password.length < 6)
      return res.status(400).json({ error: 'PASSWORD_MIN_6_CHARS' });
    if (!/^[a-zA-Z0-9_]+$/.test(username))
      return res.status(400).json({ error: 'USERNAME_ALPHANUMERIC_ONLY' });

    const existing = users.findUserIdByUsername(username);
    if (existing) return res.status(409).json({ error: 'USERNAME_TAKEN' });

    const hash = await bcrypt.hash(password, 10);
    const id   = uuidv4();

    try {
      users.insertUser(id, username, email, hash);
    } catch (e) {
      // Two registrations for the same name that overlap while one awaits bcrypt both pass the check above; the loser hits UNIQUE.
      if (/UNIQUE.*\busers\.username\b/i.test(String(e?.message))) return res.status(409).json({ error: 'USERNAME_TAKEN' });
      throw e;
    }

    const token = signToken({ id, username });
    res.status(201).json({ token, user: { id, username } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'CREDENTIALS_REQUIRED' });

    const user = users.findUserByUsername(username);
    if (!user) return res.status(401).json({ error: 'INVALID_CREDENTIALS' });

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) return res.status(401).json({ error: 'INVALID_CREDENTIALS' });

    const token = signToken({ id: user.id, username: user.username });
    res.json({ token, user: { id: user.id, username: user.username } });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  }
});

// GET /api/auth/me  (verify token)
router.get('/me', (req, res) => {
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ')) return res.status(401).json({ error: 'NO_TOKEN' });
  let payload;
  try {
    const { verifyToken } = require('./jwt');
    payload = verifyToken(auth.slice(7));
  } catch {
    return res.status(401).json({ error: 'INVALID_TOKEN' });
  }
  if (typeof payload?.id !== 'string') return res.status(401).json({ error: 'INVALID_TOKEN' });
  // A database failure is not a bad token: report it as a server error.
  try {
    const user = users.findUserById(payload.id);
    if (!user) return res.status(404).json({ error: 'USER_NOT_FOUND' });
    res.json({ user });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'INTERNAL_ERROR' });
  }
});

module.exports = router;

import { Router } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/auth.js';
import { authenticate } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';

const router = Router();

// Compatibility login endpoint backed by Better Auth
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const authResponse = await auth.api.signInEmail({
      body: {
        email: String(email).trim().toLowerCase(),
        password: String(password),
      },
      headers: fromNodeHeaders(req.headers),
      asResponse: true,
    });

    const data = await authResponse.json().catch(() => ({}));
    if (!authResponse.ok) {
      return res.status(authResponse.status || 401).json({
        error: data?.message || data?.error || 'Invalid email or password.',
      });
    }

    const signedToken = authResponse.headers.get('set-auth-token');
    const setCookie = authResponse.headers.get('set-cookie');
    if (setCookie) {
      res.setHeader('Set-Cookie', setCookie);
    }
    if (signedToken) {
      res.setHeader('set-auth-token', signedToken);
    }

    const numericId = Number(data?.user?.id);
    const dbUser = Number.isInteger(numericId)
      ? await prisma.user.findUnique({
          where: { id: numericId },
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
            phone: true,
          },
        })
      : null;

    return res.json({
      token: signedToken || data?.token,
      user: dbUser || {
        id: numericId,
        name: data?.user?.name,
        email: data?.user?.email,
        role: data?.user?.role || 'TELECALLER',
        phone: data?.user?.phone || null,
      },
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Failed to process login request.' });
  }
});

router.get('/me', authenticate, async (req, res) => {
  return res.json({ user: req.user });
});

export default router;

import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';

export async function authenticate(req, res, next) {
  try {
    const headers = fromNodeHeaders(req.headers);
    const queryToken =
      typeof req.query?.token === 'string' ? req.query.token.trim() : null;

    if (!headers.get('authorization') && queryToken) {
      headers.set('authorization', `Bearer ${queryToken}`);
    }

    const sessionData = await auth.api.getSession({ headers });
    if (!sessionData?.session || !sessionData?.user) {
      return res
        .status(401)
        .json({ error: 'Authentication required. Please sign in.' });
    }

    const numericUserId = Number(sessionData.user.id);
    if (!Number.isInteger(numericUserId)) {
      return res
        .status(401)
        .json({ error: 'Invalid or expired session token.' });
    }

    const user = await prisma.user.findUnique({
      where: { id: numericUserId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        phone: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return res
        .status(401)
        .json({ error: 'Account is inactive or no longer exists.' });
    }

    req.user = user;
    req.authSession = sessionData.session;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res
        .status(403)
        .json({ error: 'Forbidden: insufficient permissions.' });
    }
    next();
  };
}

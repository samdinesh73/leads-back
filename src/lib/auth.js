import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { APIError, betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { bearer } from 'better-auth/plugins';
import { dash } from '@better-auth/infra';
import { prisma } from './prisma.js';

const trustedOrigins = Array.from(
  new Set(
    [
      ...(process.env.CORS_ORIGIN || 'http://localhost:3000')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      process.env.BETTER_AUTH_URL?.trim(),
      'http://localhost:5000',
      'leads-mobile://app',
    ].filter(Boolean)
  )
);

const baseURL = process.env.BETTER_AUTH_URL?.trim() || {
  allowedHosts: ['localhost:*', '127.0.0.1:*', '*.hostingersite.com', '*'],
  fallback: 'http://localhost:5000',
  protocol: 'auto',
};

const hasGoogleOAuth = Boolean(
  process.env.GOOGLE_CLIENT_ID?.trim() &&
    process.env.GOOGLE_CLIENT_SECRET?.trim()
);

const isProd = process.env.NODE_ENV === 'production';

export const auth = betterAuth({
  appName: 'Leads CRM',
  secret:
    process.env.BETTER_AUTH_SECRET ||
    process.env.JWT_SECRET ||
    'leads_crm_better_auth_dev_secret_change_me',
  baseURL,
  trustedOrigins,
  database: prismaAdapter(prisma, {
    provider: 'mysql',
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 6,
    password: {
      hash: async (password) => bcrypt.hash(password, 10),
      verify: async ({ hash, password }) => bcrypt.compare(password, hash),
    },
  },
  ...(hasGoogleOAuth
    ? {
        socialProviders: {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID.trim(),
            clientSecret: process.env.GOOGLE_CLIENT_SECRET.trim(),
          },
        },
      }
    : {}),
  user: {
    additionalFields: {
      role: {
        type: 'string',
        required: false,
        defaultValue: 'TELECALLER',
        input: false,
      },
      phone: {
        type: 'string',
        required: false,
        input: true,
      },
      isActive: {
        type: 'boolean',
        required: false,
        defaultValue: true,
        input: false,
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh daily on activity
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const numericUserId = Number(session.userId);
          if (Number.isInteger(numericUserId)) {
            const dbUser = await prisma.user.findUnique({
              where: { id: numericUserId },
              select: { isActive: true },
            });
            if (!dbUser || !dbUser.isActive) {
              throw new APIError('UNAUTHORIZED', {
                message: 'Invalid credentials or inactive account.',
              });
            }
          }
          return { data: session };
        },
      },
    },
  },
  plugins: [bearer(), dash()],
  advanced: {
    database: {
      generateId: 'serial',
    },
    trustedProxyHeaders: true,
    ...(isProd
      ? {
          defaultCookieAttributes: {
            sameSite: 'none',
            secure: true,
          },
        }
      : {}),
  },
});

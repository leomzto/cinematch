import { createClerkClient } from '@clerk/backend';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';

function loadRootEnvNonDestructive() {
  const envPath = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIndex = trimmed.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = trimmed.slice(0, eqIndex).trim();
    const rawVal = trimmed.slice(eqIndex + 1).trim();
    const unquoted =
      (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
      (rawVal.startsWith("'") && rawVal.endsWith("'"))
        ? rawVal.slice(1, -1)
        : rawVal;
    if (!process.env[key]) {
      process.env[key] = unquoted;
    }
  }
}

function splitDisplayName(displayName) {
  if (!displayName || typeof displayName !== 'string') {
    return { firstName: undefined, lastName: undefined };
  }
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: undefined, lastName: undefined };
  if (parts.length === 1) return { firstName: parts[0], lastName: undefined };
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

function isBcryptHash(hash) {
  return typeof hash === 'string' && /^\$2[aby]\$\d{2}\$.{53}$/.test(hash);
}

async function main() {
  loadRootEnvNonDestructive();

  const apply = process.argv.includes('--apply');
  const dryRun = !apply || process.argv.includes('--dry-run');

  if (!process.env.DATABASE_URL) {
    console.error('ERRO: DATABASE_URL não definida no ambiente ou no arquivo .env.');
    process.exit(1);
  }

  const secretKey = process.env.CLERK_SECRET_KEY;
  if (apply && !secretKey) {
    console.error(
      'ERRO: --apply requer CLERK_SECRET_KEY da aplicação app_3MtaXtb2G5SbHB8X9dPEBmXXezV configurada no ambiente.',
    );
    process.exit(1);
  }

  const prisma = new PrismaClient();
  const clerk = secretKey ? createClerkClient({ secretKey }) : null;

  try {
    const users = await prisma.user.findMany({
      where: { clerkUserId: null },
      select: {
        id: true,
        email: true,
        username: true,
        displayName: true,
        passwordHash: true,
        emailVerified: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    console.log(
      JSON.stringify(
        {
          mode: apply ? 'APPLY' : 'DRY_RUN',
          clerkApiConfigured: Boolean(clerk),
          pendingMigrationCount: users.length,
        },
        null,
        2,
      ),
    );

    const summary = {
      total: users.length,
      linkedExisting: 0,
      created: 0,
      planned: 0,
      errors: [],
    };

    for (const user of users) {
      const hasBcrypt = isBcryptHash(user.passwordHash);
      const { firstName, lastName } = splitDisplayName(user.displayName);

      if (dryRun && !apply) {
        const plan = {
          userId: user.id,
          username: `@${user.username}`,
          emailDomain: user.email.includes('@') ? user.email.split('@')[1] : 'unknown',
          authStrategy: hasBcrypt
            ? 'bcrypt_password_preserved'
            : 'activation_reset_or_oauth_linking',
          externalId: user.id,
        };
        summary.planned += 1;
        console.log('PLAN:', JSON.stringify(plan));
        continue;
      }

      try {
        // Verificar se já existe usuário no Clerk com externalId == User.id
        const existingByExt = await clerk.users.getUserList({
          externalId: [user.id],
          limit: 1,
        });

        let clerkUser = existingByExt.data?.[0];

        if (!clerkUser) {
          const existingByEmail = await clerk.users.getUserList({
            emailAddress: [user.email],
            limit: 1,
          });
          if (existingByEmail.data?.[0]) {
            clerkUser = existingByEmail.data[0];
            if (!clerkUser.externalId) {
              clerkUser = await clerk.users.updateUser(clerkUser.id, {
                externalId: user.id,
                username: clerkUser.username ?? user.username,
              });
            }
            summary.linkedExisting += 1;
          }
        } else {
          summary.linkedExisting += 1;
        }

        if (!clerkUser) {
          clerkUser = await clerk.users.createUser({
            externalId: user.id,
            username: user.username,
            emailAddress: [user.email],
            firstName,
            lastName,
            createdAt: user.createdAt,
            skipLegalChecks: true,
            ...(hasBcrypt
              ? {
                  passwordDigest: user.passwordHash,
                  passwordHasher: 'bcrypt',
                }
              : {
                  skipPasswordRequirement: true,
                }),
          });
          summary.created += 1;
        }

        await prisma.user.update({
          where: { id: user.id },
          data: {
            clerkUserId: clerkUser.id,
            externalAuthUnlinkedAt: null,
          },
        });

        console.log(
          'MIGRATED:',
          JSON.stringify({
            userId: user.id,
            username: `@${user.username}`,
            clerkUserId: clerkUser.id,
          }),
        );
      } catch (err) {
        const clerkDetails = Array.isArray(err?.errors)
          ? err.errors.map((e) => e.longMessage || e.message).filter(Boolean).join('; ')
          : '';
        const message = clerkDetails || (err instanceof Error ? err.message : String(err));
        summary.errors.push({ userId: user.id, username: `@${user.username}`, error: message });
        console.error(
          'ERROR:',
          JSON.stringify({ userId: user.id, username: `@${user.username}`, error: message }),
        );
      }
    }

    console.log('SUMMARY:', JSON.stringify(summary, null, 2));
    if (summary.errors.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

void main();

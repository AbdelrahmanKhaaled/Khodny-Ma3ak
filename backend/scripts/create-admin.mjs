// Operator bootstrap: create an admin account. There is NO default admin and NO default password.
//
//   $env:ADMIN_BOOTSTRAP_PASSWORD = '<a strong password typed by the operator>'   # never put it in .env or git
//   node scripts/create-admin.mjs --email ops@example.com --name "Operations" --role SUPER_ADMIN
//   Remove-Item Env:ADMIN_BOOTSTRAP_PASSWORD
//
// Requires the identity tables (identity migration approved and applied) and seeded roles.
import { parseArgs } from 'node:util';
import { loadEnv } from '../src/config/env.js';
import { createDatabase } from '../src/infrastructure/database/prisma.js';
import { createPasswordHasher, createHasher, PASSWORD_POLICY } from '../src/modules/auth/index.js';
import { createAuditService } from '../src/modules/audit/index.js';
import { emailSchema, fullNameSchema } from '../src/modules/users/index.js';

const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' }, role: { type: 'string' } } });
const fail = (msg) => {
  console.error(`create-admin: ${msg}`);
  process.exit(2);
};
const email = emailSchema.safeParse(values.email ?? '');
const name = fullNameSchema.safeParse(values.name ?? '');
if (!email.success) fail('--email is missing or invalid');
if (!name.success) fail('--name is missing or invalid');
const password = process.env.ADMIN_BOOTSTRAP_PASSWORD ?? '';
if (password.length < PASSWORD_POLICY.minLength || password.length > PASSWORD_POLICY.maxLength) fail(`ADMIN_BOOTSTRAP_PASSWORD must be ${PASSWORD_POLICY.minLength}-${PASSWORD_POLICY.maxLength} characters`);

const env = await loadEnv();
if (!env.AUTH_HMAC_SECRET) fail('AUTH_HMAC_SECRET is required');
const db = createDatabase(env, { warn() {} });
const prisma = await db.getClient();
const passwords = createPasswordHasher(env);
const audit = createAuditService({ hasher: createHasher(env.AUTH_HMAC_SECRET), logger: console });
try {
  const passwordHash = await passwords.hash(password);
  const userId = await prisma.$transaction(async (tx) => {
    const role = values.role ? await tx.role.findUnique({ where: { code: values.role } }) : null;
    if (values.role && !role) throw new Error(`role ${values.role} not found (run the seed first)`);
    const user = await tx.user.create({ data: { phoneE164: null }, select: { id: true } });
    await tx.adminProfile.create({ data: { userId: user.id, email: email.data, displayName: name.data, passwordHash } });
    if (role) await tx.userRole.create({ data: { userId: user.id, roleId: role.id, assignedBy: null } });
    await audit.record(tx, { action: 'identity.admin_created', resourceType: 'user', resourceId: user.id, metadata: { role: values.role ?? null, via: 'cli' } }, { actorType: 'SYSTEM' });
    return user.id;
  });
  console.log(`create-admin: admin ${userId} created${values.role ? ` with role ${values.role}` : ' (no role: no permissions)'}`);
} catch (err) {
  if (err?.code === 'P2002') fail('an admin with this email already exists');
  fail(err.message);
} finally {
  await db.disconnect();
}

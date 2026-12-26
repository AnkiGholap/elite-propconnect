import readline from "node:readline";
import { hashPassword } from "better-auth/crypto";
import { db } from "@/server/db";

const MIN_PASSWORD = 12;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ask(question: string, hidden = false): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return new Promise((resolve) => {
    if (hidden) {
      const out = rl as unknown as { _writeToOutput: (s: string) => void };
      out._writeToOutput = (s: string) => {
        if (s.includes(question)) process.stdout.write(s);
      };
    }
    rl.question(question, (answer) => {
      if (hidden) process.stdout.write("\n");
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");

  const existing = await db.userMembership.findFirst({ where: { role: "SUPER_ADMIN", active: true } });
  if (existing) throw new Error("A Super Admin already exists. Bootstrap refused; manage users from the admin panel.");

  const interactive = !!process.stdin.isTTY;
  const email = (process.env.BOOTSTRAP_EMAIL ?? (interactive ? await ask("Super Admin email: ") : "")).trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error("A valid email is required (BOOTSTRAP_EMAIL or interactive prompt)");

  let password = process.env.BOOTSTRAP_PASSWORD;
  if (!password) {
    if (!interactive) throw new Error("BOOTSTRAP_PASSWORD is required when not running in a terminal");
    password = await ask("Password (min 12 chars, hidden): ", true);
    const confirm = await ask("Confirm password: ", true);
    if (password !== confirm) throw new Error("Passwords do not match");
  }
  if (password.length < MIN_PASSWORD) throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
  if (password.length > 128) throw new Error("Password must be at most 128 characters");
  if (await db.user.findUnique({ where: { email } })) throw new Error("A user with that email already exists");

  const name = (process.env.BOOTSTRAP_NAME ?? "Super Admin").trim() || "Super Admin";
  const passwordHash = await hashPassword(password);

  const userId = await db.$transaction(async (tx) => {
    const org = await tx.organization.upsert({
      where: { slug: "epc" }, update: {}, create: { type: "BROKERAGE", name: "ElitePropConnect", slug: "epc" },
    });
    const user = await tx.user.create({ data: { email, name, emailVerified: true, twoFactorEnabled: false, active: true } });
    await tx.account.create({ data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash } });
    await tx.userMembership.create({ data: { userId: user.id, organizationId: org.id, role: "SUPER_ADMIN" } });
    await tx.auditLog.create({ data: { actorId: null, action: "admin.bootstrap", resource: "user", resourceId: user.id } });
    return user.id;
  });

  console.info(`Super Admin created: ${email} (${userId}).`);
  console.info("Sign in, then enrol multi-factor authentication at /account/security before using /admin.");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : "Bootstrap failed");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

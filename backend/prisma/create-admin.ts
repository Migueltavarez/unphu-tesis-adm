// Crea la primera cuenta de administración de una instalación nueva.
// La contraseña se genera aquí y se muestra una sola vez.
import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';

const prisma = new PrismaClient();

async function main() {
  const [email, firstName, lastName] = process.argv.slice(2);
  if (!lastName || !email.includes('@')) throw new Error('Uso: create-admin.js correo nombre apellido');
  if (await prisma.user.count({ where: { role: UserRole.ADMIN } })) {
    throw new Error('Ya existe una cuenta de administración. Crea las demás desde la plataforma');
  }
  const password = randomBytes(12).toString('base64url');
  await prisma.user.create({
    data: {
      email: email.trim().toLowerCase(), firstName, lastName,
      password: await bcrypt.hash(password, 10), role: UserRole.ADMIN, emailVerified: true,
    },
  });
  console.log(`Cuenta creada: ${email}\nContraseña temporal: ${password}\nCámbiala al entrar.`);
}

main()
  .catch((e) => { console.error(e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

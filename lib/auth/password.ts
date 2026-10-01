import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

/** Mesmo custo dos outros três SaaS — trocar aqui invalidaria comparações existentes. */
const BCRYPT_ROUNDS = 10;

export async function hashPassword(plain: string): Promise<string> {
  if (plain.length < 12) {
    // Mais exigente que os produtos de propósito: aqui não há cliente final
    // digitando no celular, são poucos operadores com gerenciador de senha.
    throw new Error('Senha do painel precisa de pelo menos 12 caracteres.');
  }
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}

/**
 * Hash descartável com o mesmo custo de um bcrypt real.
 *
 * Usado quando o e-mail não existe: sem isso, a rota de login responde
 * visivelmente mais rápido para e-mail desconhecido do que para senha errada,
 * e isso é um oráculo de enumeração de contas — mede-se com um cronômetro.
 */
const DUMMY_HASH = bcrypt.hashSync('cuscuz-dummy-para-igualar-o-tempo', BCRYPT_ROUNDS);

export async function burnPasswordTime(): Promise<void> {
  await bcrypt.compare('nao-importa', DUMMY_HASH);
}

/** Alfabeto sem 0/O/1/l/I — estas senhas são ditadas por telefone e digitadas à mão. */
const UNAMBIGUOUS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

export function generatePassword(length = 16): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += UNAMBIGUOUS[bytes[i]! % UNAMBIGUOUS.length];
  }
  return out;
}

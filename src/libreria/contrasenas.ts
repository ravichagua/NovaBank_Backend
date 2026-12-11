import { Algorithm, hash, verify } from "@node-rs/argon2";
import bcrypt from "bcryptjs";

const opciones = {
  algorithm: Algorithm.Argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
};

export function hashearContrasena(contrasena: string): Promise<string> {
  return hash(contrasena, opciones);
}

export function esHashBcrypt(hashGuardado: string): boolean {
  return /^\$2[aby]?\$/.test(hashGuardado);
}

export function verificarContrasena(contrasena: string, hashGuardado: string): Promise<boolean> {
  if (esHashBcrypt(hashGuardado)) return bcrypt.compare(contrasena, hashGuardado);
  if (hashGuardado.startsWith("$argon2id$")) return verify(hashGuardado, contrasena);
  return Promise.resolve(false);
}

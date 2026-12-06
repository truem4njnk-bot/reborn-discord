import { PermissionFlagsBits } from 'discord.js';
import type { Perm } from '../config/blueprint/types.js';

export function permBits(perms: readonly Perm[]): bigint {
  let bits = 0n;
  for (const p of perms) {
    const bit = PermissionFlagsBits[p];
    if (bit === undefined) throw new Error(`Unknown permission ${p}`);
    bits |= bit;
  }
  return bits;
}

export function permString(perms: readonly Perm[]): string {
  return permBits(perms).toString();
}

export function permNames(bits: bigint | string): Perm[] {
  const b = typeof bits === 'string' ? BigInt(bits) : bits;
  return (Object.keys(PermissionFlagsBits) as Perm[]).filter(
    (k) => (b & PermissionFlagsBits[k]) === PermissionFlagsBits[k],
  );
}

export function hasAll(bits: bigint, required: bigint): boolean {
  if ((bits & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator) return true;
  return (bits & required) === required;
}

export function missing(bits: bigint, required: readonly Perm[]): Perm[] {
  if ((bits & PermissionFlagsBits.Administrator) === PermissionFlagsBits.Administrator) return [];
  return required.filter((p) => (bits & PermissionFlagsBits[p]) !== PermissionFlagsBits[p]);
}

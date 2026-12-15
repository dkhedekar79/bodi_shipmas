export interface ChallengeMember {
  id: string;
  name: string | null;
  focusing: boolean;
  lockIns: number;
}

export interface Challenge {
  id: string;
  name: string;
  inviteCode: string;
  members: ChallengeMember[];
}

export function normalizeChallengeCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 32) return null;
  const code = value.toUpperCase().replace(/[\s-]/g, "");
  return /^[ABCDEFGHJKMNPQRSTVWXYZ0-9]{12}$/.test(code) ? code : null;
}

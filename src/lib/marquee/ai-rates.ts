/** Whole USD micros. 1_000_000 micros = $1. Rates are USD micros per 1,000,000 tokens. */

export function costMicros(inputTokens: number, outputTokens: number, inputPerMtok: number, outputPerMtok: number) {
  const input = Math.max(0, Math.round(inputTokens));
  const output = Math.max(0, Math.round(outputTokens));
  const inRate = Math.max(0, Math.round(inputPerMtok));
  const outRate = Math.max(0, Math.round(outputPerMtok));
  if ((!input && !output) || (!inRate && !outRate)) return 0;
  return Math.round((input * inRate + output * outRate) / 1_000_000);
}

export function dollarsToRate(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1000) return null;
  return Math.round(amount * 1_000_000);
}

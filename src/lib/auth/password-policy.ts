export const PASSWORD_RULE = "Use at least 8 characters, with one uppercase letter, one number, and one symbol.";

export function passwordProblem(password: string): string | null {
  if (password.length < 8 || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return PASSWORD_RULE;
  }
  return null;
}

export function isPhone(value: string): boolean {
  return /^1\d{10}$/.test(value.trim());
}

export function isValidEmail(value: string): boolean {
  const email = value.trim();
  return email.length <= 320 && /^[^@\s]+@[^@.\s]+(?:\.[^@.\s]+)+$/.test(email);
}

// TextEncoder isn't available in every React Native runtime.
export function utf8Length(value: string): number {
  return Array.from(value).reduce((total, character) => {
    const point = character.codePointAt(0)!;
    return total + (point <= 0x7f ? 1 : point <= 0x7ff ? 2 : point <= 0xffff ? 3 : 4);
  }, 0);
}

export function isValidExistingPassword(value: string): boolean {
  // Older passwords were accepted using UTF-16 code units on the server.
  return value.length >= 8 && utf8Length(value) <= 72;
}

export function isValidPassword(value: string): boolean {
  return Array.from(value).length >= 8 && utf8Length(value) <= 72;
}

export function isValidResetCode(value: string): boolean {
  return value.length === 6 && /^[0-9]{6}$/.test(value);
}

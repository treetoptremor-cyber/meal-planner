// Barcode numbers on food packages: UPC-A (12 digits), UPC-E (8, compressed), EAN-8 and
// EAN-13. Shared by server and browser code.

function checkDigitOk(digits: string): boolean {
  let sum = 0;
  for (let i = digits.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) sum += Number(digits[i]) * weight;
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

/** The digits of a valid barcode number, or null. Spaces and dashes are allowed in. */
export function readGtin(text: string): string | null {
  const digits = text.replace(/[\s-]/g, "");
  return /^(\d{8}|\d{12,14})$/.test(digits) && checkDigitOk(digits) ? digits : null;
}

/** A scanned UPC-E as the UPC-A it stands for, which is how food databases list it. */
export function expandUpcE(code: string): string {
  if (!/^[01]\d{7}$/.test(code)) return code;
  const [system, a, b, c, d, e, last, check] = code;
  const body =
    last <= "2"
      ? `${a}${b}${last}0000${c}${d}${e}`
      : last === "3"
        ? `${a}${b}${c}00000${d}${e}`
        : last === "4"
          ? `${a}${b}${c}${d}00000${e}`
          : `${a}${b}${c}${d}${e}0000${last}`;
  return `${system}${body}${check}`;
}

/** The ways the same number may be written: with leading zeros up to 12, 13 or 14 digits. */
export function gtinVariants(code: string): string[] {
  const bare = code.replace(/^0+/, "");
  const padded = [12, 13, 14].filter((length) => length >= bare.length).map((length) => bare.padStart(length, "0"));
  return [...new Set([code, ...padded])];
}

export const sameGtin = (a: string, b: string) => a.replace(/^0+/, "") === b.replace(/^0+/, "");

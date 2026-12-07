/**
 * FE-05 phone rules. Pure, shared by the sign-in screens and the mock backend.
 * Phone numbers must include the country code (E.164): the PRD targets Nigeria, Ghana and the UK/US
 * diaspora, so a local "080…" number is ambiguous.
 */

/** "+234 801-234 5678" → "+2348012345678"; "00233…" → "+233…". Null if not a full international number. */
export function normalisePhone(input: string): string | null {
  const s = input.trim().replace(/[\s\-().]/g, '');
  const intl = s.startsWith('00') ? `+${s.slice(2)}` : s;
  return /^\+[1-9]\d{7,14}$/.test(intl) ? intl : null;
}

/**
 * For the sign-in screens: phone numbers must be international (E.164), e.g. +2348012345678. Accepts spaces,
 * dashes, "00" or a missing "+"; refuses a local number starting with 0, because the country is unknown.
 * Throws an Error with a message for the person.
 */
export function toInternationalPhone(raw: string): string {
  let p = raw.trim().replace(/[\s\-.()]/g, '');
  if (p.startsWith('00')) p = `+${p.slice(2)}`;
  else if (/^[1-9]\d{6,14}$/.test(p)) p = `+${p}`;
  if (/^0\d+$/.test(p)) {
    throw new Error('Add your country code and drop the first 0, e.g. 08012345678 becomes +2348012345678.');
  }
  if (!/^\+[1-9]\d{6,14}$/.test(p)) {
    throw new Error('Enter the phone number in international format, e.g. +2348012345678.');
  }
  return p;
}

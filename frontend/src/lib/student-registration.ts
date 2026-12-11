export const STUDENT_PASSWORD_MIN_LENGTH = 12;
export const STUDENT_PASSWORD_MAX_LENGTH = 128;

export type StudentRegistration = {
  fullName: string;
  email: string;
  phone: string;
  password: string;
};

export function normalizeStudentEmail(value: string): string | null {
  const email = value.normalize("NFC").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/** Normalize an international phone number to E.164; require the country code. */
export function normalizeStudentPhone(value: string): string | null {
  let phone = value.normalize("NFKC").trim();
  if (!phone || phone.length > 40 || !/^[+\d\s().-]+$/.test(phone)) return null;
  phone = phone.replace(/[\s().-]/g, "");
  if (phone.startsWith("00")) phone = `+${phone.slice(2)}`;
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return null;
  return phone;
}

export function validateStudentRegistration(value: Record<string, unknown>): StudentRegistration | null {
  if (Object.keys(value).sort().join(",") !== "email,fullName,password,phone") return null;
  if ([value.fullName, value.email, value.phone, value.password].some((field) => typeof field !== "string")) return null;

  const rawName = value.fullName as string;
  const rawEmail = value.email as string;
  const rawPhone = value.phone as string;
  const password = value.password as string;
  const fullName = rawName.normalize("NFC").trim().replace(/\s+/gu, " ");
  const email = normalizeStudentEmail(rawEmail);
  const phone = normalizeStudentPhone(rawPhone);
  if (fullName.length < 2 || fullName.length > 100 || /[\u0000-\u001f\u007f-\u009f]/u.test(fullName) ||
      !email || !phone || password.length < STUDENT_PASSWORD_MIN_LENGTH ||
      password.length > STUDENT_PASSWORD_MAX_LENGTH || password.includes("\u0000")) return null;
  return { fullName, email, phone, password };
}

export function normalizeLoginIdentifier(value: string): { email: string | null; phone: string | null } | null {
  const email = normalizeStudentEmail(value);
  if (email) return { email, phone: null };
  const phone = normalizeStudentPhone(value);
  if (phone) return { email: null, phone };
  return null;
}

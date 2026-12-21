export type OrganizationRegistration = { name: string; slug: string };

export function normalizeOrganizationName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (/[\u0000-\u001f\u007f-\u009f]/u.test(value)) return null;
  const name = value.normalize("NFC").trim().replace(/\s+/gu, " ");
  const length = Array.from(name).length;
  if (length < 2 || length > 200) return null;
  return name;
}

export function normalizeOrganizationSlug(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const slug = value
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, "-")
    .replace(/-+/gu, "-");
  if (slug.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug)) return null;
  return slug;
}

export function validateOrganizationRegistration(value: Record<string, unknown>): OrganizationRegistration | null {
  const name = normalizeOrganizationName(value.name);
  const slug = normalizeOrganizationSlug(value.slug);
  return name && slug ? { name, slug } : null;
}

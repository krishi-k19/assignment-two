export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX_LENGTH = 80;

export function slugifyTitle(title) {
  const slug = String(title)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/g, "");
  return slug || "post";
}

// Base slug with room reserved for the unique-index retry suffixes
// ("-2" ... "-9999"), so no generated slug can exceed SLUG_MAX_LENGTH.
export function slugSuffixBase(base) {
  return (
    String(base)
      .replace(/-+$/g, "")
      .slice(0, SLUG_MAX_LENGTH - 5)
      .replace(/-+$/g, "") || "post"
  );
}

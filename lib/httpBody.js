export function isJsonObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export const parseCookieHeader = (header?: string): Record<string, string> => {
  if (!header) return {};
  return header.split(";").reduce<Record<string, string>>((acc, part) => {
    const eqIndex = part.indexOf("=");
    if (eqIndex > -1) {
      const key = part.slice(0, eqIndex).trim();
      const rawValue = part.slice(eqIndex + 1).trim();
      try {
        acc[key] = decodeURIComponent(rawValue);
      } catch {
        acc[key] = rawValue;
      }
    }
    return acc;
  }, {});
};

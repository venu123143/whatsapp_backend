export const formatMobileNumber = (mobile: string): string => {
  if (!mobile) return "";
  const cleaned = mobile.trim().replace(/\s+/g, "").replace(/[^0-9+]/g, "");
  if (!cleaned) return "";
  if (cleaned.startsWith("+91")) return cleaned;
  if (cleaned.startsWith("91") && cleaned.length === 12) return `+${cleaned}`;
  if (/^\d{10}$/.test(cleaned)) return `+91${cleaned}`;
  return `+91${cleaned.replace(/^\+?91/, "")}`;
};

export const formatUserDisplay = (user: { name?: string; mobile: string }): string =>
  user.name?.trim() || user.mobile;

export const userHelper = {
  formatMobileNumber,
  formatUserDisplay,
};

export default userHelper;

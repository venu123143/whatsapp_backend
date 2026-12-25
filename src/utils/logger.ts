export const logger = {
  info: (scope: string, message: string, meta?: unknown): void => {
    if (meta !== undefined) {
      console.log(`[${scope}] ${message}`, meta);
      return;
    }
    console.log(`[${scope}] ${message}`);
  },
  warn: (scope: string, message: string, meta?: unknown): void => {
    if (meta !== undefined) {
      console.warn(`[${scope}] ${message}`, meta);
      return;
    }
    console.warn(`[${scope}] ${message}`);
  },
  error: (scope: string, message: string, meta?: unknown): void => {
    if (meta !== undefined) {
      console.error(`[${scope}] ${message}`, meta);
      return;
    }
    console.error(`[${scope}] ${message}`);
  },
};

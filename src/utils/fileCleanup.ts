import fs from "fs/promises";
import { logger } from "./logger.js";

export const safeUnlink = async (filePath?: string): Promise<void> => {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch (error) {
    const err = error as NodeJS.ErrnoException;
    if (err.code !== "ENOENT") {
      logger.warn("file", `Failed to remove temp file ${filePath}: ${err.message}`);
    }
  }
};

export const safeUnlinkMany = async (filePaths: Array<string | undefined>): Promise<void> => {
  await Promise.all(filePaths.map((filePath) => safeUnlink(filePath)));
};

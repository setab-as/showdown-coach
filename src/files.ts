import { rename, writeFile } from 'node:fs/promises';

export const SAFE_ID = /^[a-z0-9-]+$/;   // ids come from the network and become file names

export async function saveJson(path: string, data: unknown): Promise<void> {
  // Renaming is all or nothing, so a stopped run leaves no half file behind.
  await writeFile(`${path}.tmp`, JSON.stringify(data));
  await rename(`${path}.tmp`, path);
}

import { rename, writeFile } from 'node:fs/promises';

export const SAFE_ID = /^[a-z0-9-]+$/;   // ids come from the network and become file names

export async function saveText(path: string, text: string): Promise<void> {
  // Renaming is all or nothing, so a stopped run leaves no half file behind.
  await writeFile(`${path}.tmp`, text);
  await rename(`${path}.tmp`, path);
}

export const saveJson = (path: string, data: unknown): Promise<void> => saveText(path, JSON.stringify(data));

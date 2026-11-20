import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export default async function setup() {
  const root = await mkdtemp(path.join(tmpdir(), 'openlovart-tests-'));
  const directories = {
    MAGICAPI_IMAGE_JOBS_DIR: 'image-jobs',
    OPENLOVART_REFERENCE_UPLOAD_DIR: 'reference-uploads',
  };
  const previous = {};
  for (const [key, directory] of Object.entries(directories)) {
    previous[key] = process.env[key];
    process.env[key] = path.join(root, directory);
  }
  return async () => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(root, { recursive: true, force: true });
  };
}

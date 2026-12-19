import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';

// Storage adapter boundary for uploaded customer print files.
// Default driver uses local disk (DATA_DIR/uploads) so local SQLite demo mode works with zero extra services.
// For multi-server production deployments, swap this module with an S3 / Cloudflare R2 / MinIO private-bucket adapter
// (see docs/PRODUCTION.md).

const safeKey = (key) => path.basename(String(key || ''));

export function createLocalStorage(baseDir) {
  const resolvePath = (key) => {
    const clean = safeKey(key);
    if (!clean || clean === '.' || clean === '..') throw new Error('Invalid storage key');
    return path.join(baseDir, clean);
  };

  return {
    driver: 'local',
    baseDir,
    ensureReady() {
      fs.mkdirSync(baseDir, { recursive: true });
    },
    putObject(key, buffer) {
      fs.mkdirSync(baseDir, { recursive: true });
      fs.writeFileSync(resolvePath(key), buffer);
    },
    statObject(key) {
      try {
        const p = resolvePath(key);
        if (!fs.existsSync(p)) return null;
        const st = fs.statSync(p);
        return { size: st.size };
      } catch {
        return null;
      }
    },
    openReadStream(key) {
      return Readable.toWeb(fs.createReadStream(resolvePath(key)));
    },
    deleteObject(key) {
      try {
        fs.rmSync(resolvePath(key), { force: true });
      } catch {}
    },
    listKeys() {
      try {
        return new Set(fs.readdirSync(baseDir));
      } catch {
        return new Set();
      }
    },
  };
}

const DEFAULT_UPLOAD_DIR = path.join(process.env.PRINTFLOW_DATA_DIR || path.join(process.cwd(), 'data'), 'uploads');
export const storage = createLocalStorage(DEFAULT_UPLOAD_DIR);
export default storage;

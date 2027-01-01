import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const TARGET_EXES = ['yt-dlp.exe', 'ffmpeg.exe', 'deno.exe', 'zbarimg.exe'];
let cachedExtraDirs: string[] | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 60_000;

/**
 * Tự động tìm thư mục chứa yt-dlp, ffmpeg, deno do WinGet cài đặt trên Windows
 * (kể cả khi terminal đang chạy `yarn dev` chưa mở lại để nạp User PATH mới).
 */
export function getMediaToolBinDirs(): string[] {
  if (process.platform !== 'win32') return [];

  const now = Date.now();
  if (cachedExtraDirs && now - cachedAt < CACHE_TTL_MS) {
    return cachedExtraDirs;
  }

  const dirs = new Set<string>();
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');

  const winGetLinks = path.join(localAppData, 'Microsoft', 'WinGet', 'Links');
  if (fs.existsSync(winGetLinks)) {
    dirs.add(winGetLinks);
  }

  const winGetPackages = path.join(
    localAppData,
    'Microsoft',
    'WinGet',
    'Packages',
  );
  if (fs.existsSync(winGetPackages)) {
    try {
      const pkgEntries = fs.readdirSync(winGetPackages, { withFileTypes: true });
      for (const entry of pkgEntries) {
        if (!entry.isDirectory()) continue;
        const lower = entry.name.toLowerCase();
        if (
          !lower.includes('yt-dlp') &&
          !lower.includes('ffmpeg') &&
          !lower.includes('deno') &&
          !lower.includes('zbar')
        ) {
          continue;
        }
        const pkgDir = path.join(winGetPackages, entry.name);
        collectBinDirs(pkgDir, 0, 3, dirs);
      }
    } catch {
      // ignore permission errors
    }
  }

  cachedExtraDirs = Array.from(dirs);
  cachedAt = now;
  return cachedExtraDirs;
}

function collectBinDirs(
  dir: string,
  depth: number,
  maxDepth: number,
  out: Set<string>,
): void {
  if (depth > maxDepth) return;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && TARGET_EXES.includes(entry.name.toLowerCase())) {
        out.add(dir);
      } else if (entry.isDirectory() && depth < maxDepth) {
        collectBinDirs(path.join(dir, entry.name), depth + 1, maxDepth, out);
      }
    }
  } catch {
    // ignore unreadable directories
  }
}

export function buildMediaExecEnv(): NodeJS.ProcessEnv {
  const extraDirs = getMediaToolBinDirs();
  if (extraDirs.length === 0) return process.env;

  const currentPath = process.env.PATH || process.env.Path || '';
  const missing = extraDirs.filter(
    (d) => !currentPath.toLowerCase().includes(d.toLowerCase()),
  );
  if (missing.length === 0) return process.env;

  const mergedPath = `${missing.join(path.delimiter)}${path.delimiter}${currentPath}`;
  return { ...process.env, PATH: mergedPath, Path: mergedPath };
}

export function resolveMediaBinary(bin: string): string {
  if (process.platform === 'win32') {
    const exeName = bin.endsWith('.exe') ? bin : `${bin}.exe`;
    for (const dir of getMediaToolBinDirs()) {
      const candidate = path.join(dir, exeName);
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  return bin;
}


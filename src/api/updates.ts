import Constants from 'expo-constants';

const REPO = 'Tvdc1998/VdC-Studios-Companion';

export interface ReleaseInfo {
  tag: string;
  name: string;
  url: string;
  apkUrl: string | null;
  body: string;
}

export function currentVersion(): string {
  return Constants.expoConfig?.version ?? '0.0.0';
}

export async function fetchLatestRelease(): Promise<ReleaseInfo> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    throw new Error(`GitHub returned ${res.status}`);
  }
  const data = (await res.json()) as any;
  const apkAsset = (data.assets ?? []).find((a: any) => String(a.name).endsWith('.apk'));
  return {
    tag: String(data.tag_name ?? ''),
    name: String(data.name ?? ''),
    url: String(data.html_url ?? ''),
    apkUrl: apkAsset ? String(apkAsset.browser_download_url) : null,
    body: String(data.body ?? ''),
  };
}

function parseVersion(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10))
    .map((n) => (Number.isFinite(n) ? n : 0));
}

export function isNewer(remote: string, local: string): boolean {
  const a = parseVersion(remote);
  const b = parseVersion(local);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

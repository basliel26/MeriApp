const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function findRcedit() {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const cacheDir = path.join(localAppData, 'electron-builder', 'Cache', 'winCodeSign');
  if (!fs.existsSync(cacheDir)) return null;

  for (const entry of fs.readdirSync(cacheDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(cacheDir, entry.name, 'rcedit-x64.exe');
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const rcedit = findRcedit();
  const exePath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const iconPath = path.resolve(__dirname, '..', 'assets', 'meriapp.ico');
  const pkg = require(path.resolve(__dirname, '..', 'package.json'));

  if (!rcedit || !fs.existsSync(exePath)) return;

  const args = [exePath];
  if (fs.existsSync(iconPath)) {
    args.push('--set-icon', iconPath);
  }
  args.push(
    '--set-version-string', 'ProductName', pkg.productName || 'MeriApp',
    '--set-version-string', 'FileDescription', pkg.productName || 'MeriApp',
    '--set-version-string', 'LegalCopyright', `Copyright © 2026 ${pkg.author || 'Basliel Getu'}`,
    '--set-file-version', pkg.version || '1.0.0',
    '--set-product-version', pkg.version || '1.0.0'
  );

  execFileSync(rcedit, args, { stdio: 'inherit' });
};

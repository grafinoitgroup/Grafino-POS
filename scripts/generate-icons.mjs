import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import pngToIcoModule from 'png-to-ico';

const pngToIco = typeof pngToIcoModule === 'function' ? pngToIcoModule : pngToIcoModule.default;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const candidates = [
  path.join(rootDir, 'assets', 'logo.jpg'),
  path.join(rootDir, 'assets', 'logo.png'),
];

const sourcePath = candidates.find((candidate) => fs.existsSync(candidate));

if (!sourcePath) {
  console.log(
    '[generate-icons] No assets/logo.jpg or assets/logo.png found. Skipping custom icon generation.'
  );
  process.exit(0);
}

async function generateIcons() {
  const assetsDir = path.join(rootDir, 'assets');
  const publicDir = path.join(rootDir, 'public');
  const buildDir = path.join(rootDir, 'build');

  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(publicDir, { recursive: true });
  fs.mkdirSync(buildDir, { recursive: true });

  const capacitorIconPath = path.join(assetsDir, 'icon.png');
  const webFaviconPath = path.join(publicDir, 'favicon.png');
  const windowsIcoPath = path.join(buildDir, 'icon.ico');

  console.log(`[generate-icons] Source logo: ${path.relative(rootDir, sourcePath)}`);

  // 1. 1024x1024 PNG for Capacitor Android icons & splash screen
  await sharp(sourcePath)
    .resize(1024, 1024, { fit: 'cover', position: 'centre' })
    .png()
    .toFile(capacitorIconPath);
  console.log(`[generate-icons] Generated ${path.relative(rootDir, capacitorIconPath)} (1024x1024)`);

  // 2. 512x512 PNG for Web browser tab & PWA icon
  await sharp(sourcePath)
    .resize(512, 512, { fit: 'cover', position: 'centre' })
    .png()
    .toFile(webFaviconPath);
  console.log(`[generate-icons] Generated ${path.relative(rootDir, webFaviconPath)} (512x512)`);

  // 3. 256x256 PNG buffer -> Windows .ico for Electron installer & window icon
  const png256Buffer = await sharp(sourcePath)
    .resize(256, 256, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();

  const icoBuffer = await pngToIco(png256Buffer);
  fs.writeFileSync(windowsIcoPath, icoBuffer);
  console.log(`[generate-icons] Generated ${path.relative(rootDir, windowsIcoPath)} (256x256 ICO)`);
}

generateIcons().catch((err) => {
  console.error('[generate-icons] Failed to generate icons:', err);
  process.exit(1);
});

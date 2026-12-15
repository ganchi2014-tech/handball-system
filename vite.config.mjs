import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));

// dictionary/ ・ icons/ ・ manifest.json はリポジトリ直下が正本（旧index.htmlと共有）。
// dev/preview はここから直接配信し、build後は dist/ へコピーする。
// （app/public に複製を置くと二重管理になるため、この方式で単一ソースを守る）
function sharedRootAssets() {
  const attach = (server) => {
    server.middlewares.use((req, res, next) => {
      const url = (req.url || '').split('?')[0];
      const m = url.match(/^\/(dictionary\/[^/]+\.md|icons\/[^/]+\.(?:png|ico)|manifest\.json)$/);
      if (!m) return next();
      const file = path.join(repoRoot, m[1]);
      if (!fs.existsSync(file)) return next();
      const type = file.endsWith('.md') ? 'text/markdown; charset=utf-8'
        : file.endsWith('.json') ? 'application/manifest+json'
        : 'image/png';
      res.setHeader('Content-Type', type);
      fs.createReadStream(file).pipe(res);
    });
  };
  return {
    name: 'shared-root-assets',
    configureServer: attach,
    configurePreviewServer: attach,
    closeBundle() {
      const dist = path.join(repoRoot, 'dist');
      if (!fs.existsSync(dist)) return;
      fs.cpSync(path.join(repoRoot, 'dictionary'), path.join(dist, 'dictionary'), { recursive: true });
      fs.cpSync(path.join(repoRoot, 'icons'), path.join(dist, 'icons'), { recursive: true });
      fs.copyFileSync(path.join(repoRoot, 'manifest.json'), path.join(dist, 'manifest.json'));
    },
  };
}

// 辞書の中身から作る短い版番号。辞書.md の取得URLに ?v= として付ける。
// 中身が変わるとURLが変わるので、ブラウザ保存（force-cache）やSWの保存に古い版が残っていても
// 新しい版を取りに行く。条件付きGET（If-None-Match）は使わない（下の⚠参照）。
function dictionaryVersion() {
  const dir = path.join(repoRoot, 'dictionary');
  const h = crypto.createHash('sha256');
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.md')).sort()) {
    h.update(name);
    h.update(fs.readFileSync(path.join(dir, name)));
  }
  return h.digest('hex').slice(0, 10);
}

export default defineConfig({
  root: 'app',
  define: {
    __DICT_VERSION__: JSON.stringify(dictionaryVersion()),
  },
  // 相対base: GitHub Pagesの /handball-system/（切替後）でも /handball-system/next/（並走中）でも動く
  base: './',
  plugins: [
    react(),
    sharedRootAssets(),
    // 手書き sw.js の後継。ビルド資産（ハッシュ付き）をプリキャッシュ＝真のオフライン対応。
    // ⚠ 辞書.md は StaleWhileRevalidate（キャッシュ即返し＋裏で更新）。旧sw.js v6/v7 と同じ挙動。
    // ⚠ 条件付きGET（If-None-Match/no-cache）は絶対に使わない。過去にGitHub Pagesの304応答で
    //    辞書が全滅した（sw.js v5事故）。Workboxは自前で条件付きヘッダを付けないため安全。
    VitePWA({
      registerType: 'autoUpdate',
      manifest: false, // 既存のルート manifest.json をそのまま使う（closeBundleでdistへコピー）
      workbox: {
        globPatterns: ['**/*.{js,css,html,png}'],
        // ⚠ 二層原則（Phase 3）: firebase チャンクは未接続端末では1バイトもロードしない。
        // プリキャッシュに含めるとコールドスタートでSWが全端末にダウンロードさせてしまうため除外。
        // （接続を選んだ端末だけが dynamic import で取得し、HTTPキャッシュに乗る）
        globIgnores: ['**/firebase-*.js'],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/dictionary/') && url.pathname.endsWith('.md'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'dictionary-md',
              expiration: { maxEntries: 64 },
            },
          },
        ],
      },
    }),
  ],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // firebase を明示名の遅延チャンクに集約（lib/fb.js の dynamic import 経由でのみロード）。
        // 名前を固定するのは上の globIgnores（SWプリキャッシュ除外）と対にするため。
        manualChunks(id) {
          if (id.includes('node_modules/firebase') || id.includes('node_modules/@firebase')) return 'firebase';
        },
      },
    },
  },
});

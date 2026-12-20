import { resolve } from 'node:path'
import { prepareCertificate } from './scripts/dev-ssl'
import { networkInterfaces } from 'node:os'
import { defineConfig, type ViteDevServer } from 'vite'
import basicSsl from '@vitejs/plugin-basic-ssl'

const addresses = Object.values(networkInterfaces()).flatMap((entries) =>
  (entries ?? [])
    .filter(
      (i) =>
        i.family === 'IPv4' && !i.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address),
    )
    .map((i) => i.address),
)

export default defineConfig(async ({ command, mode }) => {
  const dev = command === 'serve' && mode !== 'test'
  const certDir = resolve('node_modules/.vite/basic-ssl')
  if (dev && (await prepareCertificate(certDir, addresses)))
    console.log('  已更新本机 HTTPS 证书 · ' + addresses.join(' / '))
  return {
    base: './',
    optimizeDeps: {
      entries: ['index.html'],
      include: ['three', 'three/addons/utils/BufferGeometryUtils.js'],
    },
    server: {
      host: '0.0.0.0',
      port: 5173,
      watch: { ignored: ['**/PoolXR-*/**', '**/artifacts/**', '**/.local-tools/**'] },
      fs: { deny: ['.env*', '*.{crt,pem}', '**/.git/**', '**/.local-tools/**', '**/PoolXR-*/**'] },
    },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks: { three: ['three'] },
        },
      },
    },
    plugins: dev
      ? [
          basicSsl({ certDir, name: 'Rift Quarry', domains: ['localhost', ...addresses] }),
          {
            name: 'quarry-access',
            configureServer(server: ViteDevServer) {
              server.httpServer?.once('listening', () => {
                const address = server.httpServer?.address()
                if (!address || typeof address === 'string') return
                const local = 'https://localhost:' + address.port + '/'
                console.log('\n  裂隙寻晶   RIFT QUARRY')
                for (const ip of addresses)
                  console.log('  Quest 3S · 同一局域网    https://' + ip + ':' + address.port + '/')
                if (!addresses.length) console.log('  未发现局域网 IPv4，请连接 Wi-Fi 后重启。')
                console.log('  桌面模拟器               ' + local + '?sim=1')
                console.log('  资产陈列室               ' + local + '?showcase=1\n')
              })
            },
          },
        ]
      : [],
  }
})

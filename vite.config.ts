import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type ProxyOptions } from 'vite'

// The build is served from /table/ on the WordPress host (see README, Deploy);
// preview matches it, and dev stays at /. Vercel (VERCEL=1 in its builds)
// serves from / until the kiosk moves over: drop that check with the project.
const BUILD_BASE = process.env.VERCEL ? '/' : '/table/'

// Which build a page is running, for the CMS's Table Diagnostics (see
// src/monitor/report.ts): when it was built, and the commit on CI.
const BUILD_ID = `${new Date().toISOString().slice(0, 16)}Z ${process.env.GITHUB_SHA?.slice(0, 7) ?? 'local'}`

// https://vite.dev/config/
export default defineConfig(({ command, mode, isPreview }) => {
  const dev = command === 'serve' && !isPreview
  const contentUrl = loadEnv(mode, process.cwd(), 'VITE_').VITE_CONTENT_URL
  const cms = dev && contentUrl ? new URL(contentUrl) : null

  return {
    plugins: [react(), tailwindcss()],
    base: command === 'build' || isPreview ? BUILD_BASE : '/',
    define: {
      'import.meta.env.VITE_APP_BUILD': JSON.stringify(BUILD_ID),
      // Dev: the app asks its own server for content (proxied below), so a
      // phone or the table on the network can test against the Local CMS,
      // whose name (maytable.local) only this machine resolves.
      ...(cms && { 'import.meta.env.VITE_CONTENT_URL': JSON.stringify(cms.pathname + cms.search) }),
    },
    server: cms ? { proxy: cmsProxy(cms.origin) } : undefined,
  }
})

/**
 * Dev only: /wp-json and /wp-content passed through to the CMS. Content
 * names its photos by absolute URL (http://maytable.local/wp-content/...),
 * so those are made relative on the way through, to come back via here too.
 */
function cmsProxy(origin: string): Record<string, ProxyOptions> {
  // The origin, plain or with JSON's escaped slashes (http:\/\/...).
  const absolute = new RegExp(origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\//g, '\\\\?\\/'), 'g')
  return {
    '/wp-content': { target: origin, changeOrigin: true },
    '/wp-json': {
      target: origin,
      changeOrigin: true,
      selfHandleResponse: true,
      configure: (proxy) => {
        // Uncompressed, so the body can be rewritten.
        proxy.on('proxyReq', (proxyReq) => proxyReq.setHeader('accept-encoding', 'identity'))
        proxy.on('proxyRes', (proxyRes, _req, res) => {
          const chunks: Buffer[] = []
          proxyRes.on('data', (chunk: Buffer) => chunks.push(chunk))
          proxyRes.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8').replace(absolute, '')
            const headers = { ...proxyRes.headers }
            delete headers['content-length']
            res.writeHead(proxyRes.statusCode ?? 502, headers)
            res.end(body)
          })
        })
      },
    },
  }
}

import { defineConfig } from 'vite'
// 相对路径：构建产物放在任何目录、任何静态服务器都能直接打开
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 1200 } })

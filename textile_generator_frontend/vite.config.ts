import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';

// The API is proxied so the app and API share one origin: the JWT can live in an
// httpOnly, SameSite=Strict cookie instead of localStorage.
const api = { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } };

export default defineConfig({
  plugins: [react()],
  server: { proxy: api },
  preview: { proxy: api },
  build: { sourcemap: false },
});

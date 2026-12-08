import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(() => {
  const isSingleFile = process.env.VITE_SINGLEFILE === '1';
  const base = process.env.VITE_BASE_PATH || './';

  return {
    base,
    plugins: isSingleFile ? [react(), viteSingleFile()] : [react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
    },
  };
});

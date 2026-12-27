import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The app connects to /gun on its own address. Pass that on to a GUN relay.
const proxy = { '/gun': { target: 'http://localhost:8765', ws: true } };

export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy }
});

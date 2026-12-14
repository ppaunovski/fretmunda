import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run dev:phone` serves over HTTPS on your local network, because phone browsers only
// allow the microphone and screen wake lock on secure origins. The certificate is self-signed:
// accept the warning once on the phone.
const phone = process.env.PHONE === '1';

export default defineConfig({
  plugins: [react(), ...(phone ? [basicSsl()] : [])],
  server: phone ? { host: true } : {},
});

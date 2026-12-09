// Dev-server proxy: /api/* -> Laravel Go API.
// In Docker the API is reachable as http://api:8000; outside Docker, localhost:8000.
export default {
  '/api': {
    target: process.env.API_PROXY_TARGET ?? 'http://localhost:8000',
    secure: false,
    changeOrigin: true,
    xfwd: true,
  },
};

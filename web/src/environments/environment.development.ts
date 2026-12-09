// `npm start` / docker dev: the Angular dev server proxies /api to the Laravel Go API
// (see proxy.conf.mjs), so the browser only ever talks to one origin. No CORS needed.
export const environment = {
  apiUrl: '/api/v1',
  useMock: false,
};

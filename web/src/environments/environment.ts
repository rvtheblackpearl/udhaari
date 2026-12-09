// Production build: nginx serves Angular and proxies /api to the API container.
export const environment = {
  apiUrl: '/api/v1',
  useMock: false,
};

const PRODUCTION_API = 'https://cafe-pos-system-9ptq.onrender.com/api';

export function getApiBaseUrl(): string {
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    if (hostname === 'localhost' || hostname === '127.0.0.1') {
      return 'http://localhost:5000/api';
    }
  }
  return PRODUCTION_API;
}

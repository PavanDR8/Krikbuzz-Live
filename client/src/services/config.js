export const API_URL = import.meta.env.VITE_API_URL || '';
const wsDefault = `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
export const WS_URL = import.meta.env.VITE_WS_URL || wsDefault;

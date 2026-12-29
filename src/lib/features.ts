import { API_MODE } from './api';

/**
 * Screens the real backend does not support yet: `GET /activity` is not built, and there is no service that sends
 * push notifications. They are hidden in builds that use the real API and stay available in the demo, whose in-browser
 * backend has both. When the backend is ready, set the flag to true.
 */
export const FEATURES = {
  activity: API_MODE === 'mock',
  pushNotifications: API_MODE === 'mock',
} as const;

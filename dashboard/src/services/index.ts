/** Service binding — the single place that decides mock vs HTTP. */
import type { Services } from './contracts';
import { mockServices } from './mock';
import { apiServices } from './api';

export const API_MODE: 'mock' | 'api' = import.meta.env.VITE_API_MODE === 'api' ? 'api' : 'mock';
export const services: Services = API_MODE === 'api' ? apiServices : mockServices;
export type * from './contracts';

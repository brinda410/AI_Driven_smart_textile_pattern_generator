import axios from 'axios';
import type {
  ApiHealth,
  GenerationRequest,
  GenerationStatus,
  LearningStyle,
  ModelStats,
  PaletteColour,
  RepeatLayout,
  StyleOption,
  User,
} from '../types';
import { errorMessage } from './errors';

// Same-origin API. The session is an httpOnly cookie the browser sends itself; axios copies
// the CSRF cookie into the X-CSRF-TOKEN header on every mutating request.
const api = axios.create({
  baseURL: '',
  timeout: 20000,
  withCredentials: true,
  xsrfCookieName: 'csrf_access_token',
  xsrfHeaderName: 'X-CSRF-TOKEN',
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    if (status === 401 && !error.config?.url?.endsWith('/api/me')) {
      window.dispatchEvent(new Event('auth:expired'));
    }
    if (!error.response) window.dispatchEvent(new Event('server:unreachable'));
    return Promise.reject(new Error(errorMessage(status, error.response?.data?.error, Boolean(error.response))));
  },
);

export const getHealth = async (): Promise<ApiHealth> => (await api.get('/api/health')).data;
export const getStyles = async (): Promise<StyleOption[]> => (await api.get('/api/styles')).data.styles;
export const getStats = async (): Promise<ModelStats[]> => (await api.get('/api/stats')).data.by_model;

export async function startGeneration(payload: GenerationRequest): Promise<GenerationStatus> {
  return (await api.post('/api/generate', payload)).data.generation;
}
export async function getGenerationStatus(id: number): Promise<GenerationStatus> {
  return (await api.get(`/api/status/${id}`)).data.generation;
}
export interface HistoryPage {
  items: GenerationStatus[];
  total: number;
}
export async function getHistory(limit = 20, offset = 0): Promise<HistoryPage> {
  const { data } = await api.get('/api/history', { params: { limit, offset } });
  return { items: data.generations, total: data.total ?? data.generations.length };
}

export async function me(): Promise<User> {
  return (await api.get('/api/me')).data.user;
}
export async function login(username: string, password: string): Promise<User> {
  return (await api.post('/api/login', { username, password })).data.user;
}
export async function register(username: string, email: string, password: string): Promise<void> {
  await api.post('/api/register', { username, email, password });
}
export async function demoLogin(): Promise<User> {
  return (await api.post('/api/demo')).data.user;
}
export async function logout(): Promise<void> {
  await api.post('/api/logout');
}
export async function deleteGeneration(id: number): Promise<void> {
  await api.delete(`/api/generations/${id}`);
}

export async function rateGeneration(id: number, value: 1 | -1 | 0): Promise<GenerationStatus> {
  return (await api.post(`/api/generations/${id}/rating`, { value })).data.generation;
}
export async function getPalette(id: number, k = 6): Promise<{ colours: PaletteColour[]; screens: number }> {
  return (await api.get(`/api/generations/${id}/palette`, { params: { k } })).data;
}
export async function makeColourway(id: number, colours: string[]): Promise<GenerationStatus> {
  return (await api.post(`/api/generations/${id}/colourway`, { colours })).data.generation;
}
export async function getLearning(): Promise<LearningStyle[]> {
  return (await api.get('/api/learning')).data.styles;
}
export const exportUrl = (id: number, layout: RepeatLayout, widthCm: number, dpi: number) =>
  `/api/generations/${id}/export?layout=${layout}&width_cm=${widthCm}&dpi=${dpi}`;
export async function makeHd(id: number): Promise<GenerationStatus> {
  return (await api.post(`/api/generations/${id}/hd`)).data.generation;
}

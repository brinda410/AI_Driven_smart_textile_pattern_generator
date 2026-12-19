import axios from 'axios';
import type { ApiHealth, GenerationRequest, GenerationStatus, ModelStats, StyleOption, User } from '../types';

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
    const message = error.response?.data?.error || (status === 429 ? 'Too many requests, slow down' : 'Network error');
    return Promise.reject(new Error(message));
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
export async function getHistory(limit = 10, offset = 0): Promise<GenerationStatus[]> {
  return (await api.get('/api/history', { params: { limit, offset } })).data.generations;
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
export async function logout(): Promise<void> {
  await api.post('/api/logout');
}
export async function deleteGeneration(id: number): Promise<void> {
  await api.delete(`/api/generations/${id}`);
}

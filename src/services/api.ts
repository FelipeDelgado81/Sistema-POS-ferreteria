import axios, { isAxiosError } from 'axios';
import { queryClient, SESION_KEY } from '@/lib/queryClient';

// La sesión viaja en una cookie que el navegador envía solo. Por eso la web y la
// API comparten origen: en desarrollo, Vite reenvía /api (ver vite.config.js).
const api = axios.create({ baseURL: '/api', timeout: 10000 });

api.interceptors.response.use(undefined, (error: unknown) => {
  // La sesión venció o se cerró desde otro lado: PrivateRoute lleva al ingreso.
  if (isAxiosError(error) && error.response?.status === 401) {
    queryClient.setQueryData(SESION_KEY, null);
  }
  return Promise.reject(error);
});

export default api;

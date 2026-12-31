import axios from 'axios';

/** Message sent by the backend, or the fallback when there is none. */
export const errorMessage = (error: unknown, fallback: string): string =>
  (axios.isAxiosError<{ message?: string }>(error) && error.response?.data?.message) || fallback;

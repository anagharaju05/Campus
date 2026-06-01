import axios, { AxiosInstance } from 'axios';
import { getAPIBaseURL } from './config';

const AUTH_TOKEN_KEY = 'lf-hub-auth-token';
const SDK_TOKEN_KEY = 'token';

class RPApi {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      withCredentials: true,
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.client.interceptors.request.use((config) => {
      const token = this.getToken();
      if (token && config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    });
  }

  private getBaseURL() {
    return getAPIBaseURL();
  }

  private getToken() {
    return localStorage.getItem(AUTH_TOKEN_KEY) || localStorage.getItem(SDK_TOKEN_KEY);
  }

  private setToken(token: string) {
    localStorage.setItem(AUTH_TOKEN_KEY, token);
    localStorage.setItem(SDK_TOKEN_KEY, token);
  }

  private clearToken() {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(SDK_TOKEN_KEY);
  }

  async getCurrentUser() {
    try {
      const response = await this.client.get(`${this.getBaseURL()}/api/v1/auth/me`);
      return response.data;
    } catch (error: unknown) {
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        return null;
      }
      const message = axios.isAxiosError(error)
        ? error.response?.data?.detail || 'Failed to get user info'
        : 'Failed to get user info';
      throw new Error(message);
    }
  }

  async login() {
    // Try interactive popup first; fall back to full redirect if popup fails
    try {
      await this.loginInteractive();
      return;
    } catch (err) {
      // If popup blocked or timed out, fall back to full redirect flow
      try {
        window.location.href = `${this.getBaseURL()}/api/v1/auth/login`;
        return;
      } catch (error: unknown) {
        const message = axios.isAxiosError(error) ? error.message : 'Failed to initiate login';
        throw new Error(message);
      }
    }
  }

  async logout() {
    // Navigate to backend logout endpoint which returns a redirect URL.
    try {
      this.clearToken();
      window.location.href = `${this.getBaseURL()}/api/v1/auth/logout`;
    } catch (error: unknown) {
      const message = axios.isAxiosError(error) ? error.message : 'Failed to logout';
      throw new Error(message);
    }
  }

  handleCallback() {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token');
    const redirect = params.get('redirect') || '/';

    if (!token) {
      throw new Error('Authentication callback is missing token data');
    }

    // If this page was opened as a popup, post a message to the opener
    // window with the token and close the popup. Otherwise, behave as a
    // normal redirect flow for SPA navigation.
    try {
      const popupOpener = (window as any).opener;
      if (popupOpener && typeof popupOpener.postMessage === 'function') {
        // Post message to opener. Use a permissive targetOrigin here and
        // validate the origin in the receiver for security.
        popupOpener.postMessage({ type: 'lf-hub-auth', token, expires_at: params.get('expires_at'), token_type: params.get('token_type') }, '*');
        window.close();
        return;
      }
    } catch (e) {
      // ignore and continue with normal flow
    }

    this.setToken(token);
    window.location.replace(redirect);
  }

  async loginInteractive(timeoutMs = 120000): Promise<{ token: string; expires_at?: string | null }>
  {
    return new Promise((resolve, reject) => {
      const width = 600;
      const height = 700;
      const left = Math.max(0, Math.floor((window.screen.width - width) / 2));
      const top = Math.max(0, Math.floor((window.screen.height - height) / 2));
      const popup = window.open(`${this.getBaseURL()}/api/v1/auth/login`, 'lfhub_auth', `width=${width},height=${height},left=${left},top=${top}`);
      if (!popup) return reject(new Error('Unable to open login popup (blocked?)'));

      const origin = window.location.origin;

      const timer = setTimeout(() => {
        window.removeEventListener('message', handler);
        try {
          popup.close();
        } catch {}
        reject(new Error('Login timed out'));
      }, timeoutMs);

      const handler = (event: MessageEvent) => {
        if (event.origin !== origin) return;
        const data = event.data || {};
        if (data.type === 'lf-hub-auth' && data.token) {
          window.removeEventListener('message', handler);
          clearTimeout(timer);
          try {
            this.setToken(data.token);
          } catch {}
          try {
            popup.close();
          } catch {}
          resolve({ token: data.token, expires_at: data.expires_at });
        }
      };

      window.addEventListener('message', handler);
    });
  }
}

export const authApi = new RPApi();

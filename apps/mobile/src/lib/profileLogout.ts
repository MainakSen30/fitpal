import * as SecureStore from 'expo-secure-store';
import { publicApi } from './api';
import { createLogoutService } from './logout';
import { AUTH_TOKEN_KEY } from './signup-storage';

/** Shared by the profile overview and security screen; revoke before clearing local state. */
export const profileLogoutService = createLogoutService({
  getToken: () => SecureStore.getItemAsync(AUTH_TOKEN_KEY),
  deleteToken: () => SecureStore.deleteItemAsync(AUTH_TOKEN_KEY),
  post: ({ url, headers }) => publicApi.post(url, undefined, { headers }),
});

import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  fetchNutritionPreferences,
  fetchProfile,
  profileErrorMessage,
  profileKeys,
} from '../../lib/profile';
import { profileLogoutService } from '../../lib/profileLogout';
import { session, useSessionSnapshot } from '../../lib/session';

export function useProfileDraft<T, D>(source: T | undefined, toDraft: (value: T) => D) {
  const [draft, setDraft] = useState<D | null>(null);
  const saved = useRef<string | null>(null);

  useEffect(() => {
    if (!source) return;
    const signature = JSON.stringify(source);
    if (saved.current === signature) return;
    setDraft(toDraft(source));
    saved.current = signature;
  }, [source, toDraft]);

  function reset() {
    if (!source) return;
    setDraft(toDraft(source));
    saved.current = JSON.stringify(source);
  }

  const dirty = Boolean(
    draft && source && JSON.stringify(draft) !== JSON.stringify(toDraft(source)),
  );
  return { draft, setDraft, reset, dirty };
}

export function useProfileAccount() {
  const state = useSessionSnapshot();
  return {
    userId: state.user?.id ?? 'anonymous',
    authenticated: state.status === 'authenticated',
  };
}

export function useProfileQuery() {
  const { userId, authenticated } = useProfileAccount();
  const query = useQuery({
    queryKey: profileKeys.detail(userId),
    queryFn: fetchProfile,
    enabled: authenticated,
    staleTime: 30_000,
  });
  return {
    ...query,
    userId,
    message: query.error ? profileErrorMessage(query.error) : null,
  };
}

export function useNutritionQuery() {
  const { userId, authenticated } = useProfileAccount();
  const query = useQuery({
    queryKey: profileKeys.nutrition(userId),
    queryFn: fetchNutritionPreferences,
    enabled: authenticated,
    staleTime: 30_000,
  });
  return {
    ...query,
    userId,
    message: query.error ? profileErrorMessage(query.error) : null,
  };
}

export function useProfileLogout() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);

  async function revoke() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await profileLogoutService.revoke();
      if (result === 'cleanup-failed') {
        Alert.alert(
          'Could not sign out',
          'We could not clear the saved rest timer on this device, so your session was kept. Please try again.',
          [{ text: 'OK' }],
        );
        return;
      }
      if (result === 'local-cleanup-failed') {
        // The server already revoked the session, so authenticated screens must
        // stay closed. The gate's cleanup error offers a retry that only repeats
        // local token deletion.
        session.localCleanupFailed();
        return;
      }
      if (result === 'failed') {
        Alert.alert(
          'Unable to sign out',
          'The server session may still be active. Check your connection and try again.',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Try again', onPress: () => void revoke() },
          ],
        );
        return;
      }
      session.logoutCompleted();
      queryClient.clear();
      router.replace('/(auth)/login');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function confirm() {
    if (pending.current) return;
    Alert.alert('Sign out', 'End this session on this device and the server?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void revoke() },
    ]);
  }

  return { confirm, busy };
}

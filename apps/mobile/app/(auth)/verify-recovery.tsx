import { useEffect, useRef, useState } from 'react';
import type { TextInputInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  AuthBrand,
  AuthButton,
  AuthScreen,
  AuthTextButton,
} from '../../src/components/auth/AuthUI';
import { OtpInput, OtpMessage, OtpScreen } from '../../src/components/auth/OtpUI';
import { publicApi } from '../../src/lib/api';
import {
  isOtpComplete,
  maskOtpDestination,
  normalizeOtpInput,
  otpResendCooldownRemaining,
} from '../../src/lib/otp';
import {
  createRecoveryPost,
  sendRecoveryCode,
  verifyRecoveryCode,
} from '../../src/lib/recovery';

const recoveryPost = createRecoveryPost(publicApi);

export default function VerifyRecoveryScreen() {
  const params = useLocalSearchParams<{ identifier?: string }>();
  const identifier = typeof params.identifier === 'string' ? params.identifier.trim() : '';
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState(() => Date.now());
  const [cooldown, setCooldown] = useState(60);
  // Reset grant stays in memory only. No session, SecureStore or log is involved.
  const [resetGrant, setResetGrant] = useState<string | null>(null);
  const verifyRef = useRef(false);
  const resendRef = useRef(false);
  const otpRef = useRef<TextInputInstance | null>(null);

  useEffect(() => {
    if (!identifier) router.replace('/(auth)/forgot-password');
  }, [identifier]);

  useEffect(() => {
    const update = () => setCooldown(otpResendCooldownRemaining(lastSentAt, Date.now()));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [lastSentAt]);

  if (!identifier) {
    return (
      <AuthScreen>
        <AuthBrand />
      </AuthScreen>
    );
  }

  const onSubmit = async () => {
    if (verifyRef.current || resetGrant) return;
    if (!isOtpComplete(code)) {
      setErrorMessage('Enter the 6-digit code.');
      otpRef.current?.focus();
      return;
    }
    verifyRef.current = true;
    setVerifying(true);
    setErrorMessage(null);
    try {
      const result = await verifyRecoveryCode(identifier, code, recoveryPost);
      if (result.kind === 'verified') {
        setResetGrant(result.resetToken);
        setCode('');
        setInfoMessage('Code verified. A new-password step is required to finish.');
        return;
      }
      setErrorMessage(result.message);
    } finally {
      setVerifying(false);
      verifyRef.current = false;
    }
  };

  const onResend = async () => {
    if (resendRef.current || cooldown > 0 || resetGrant) return;
    resendRef.current = true;
    setResending(true);
    setErrorMessage(null);
    try {
      const result = await sendRecoveryCode(identifier, recoveryPost);
      if (result.kind === 'sent') {
        setLastSentAt(Date.now());
        setInfoMessage('We sent a new code.');
        return;
      }
      setErrorMessage(result.message);
    } finally {
      setResending(false);
      resendRef.current = false;
    }
  };

  return (
    <OtpScreen
      backHref="/(auth)/forgot-password"
      title="Verify it's you."
      subtitle={`We sent a 6-digit code to the verified email for ${maskOtpDestination(identifier)}.`}
      destination={`Sent to ${maskOtpDestination(identifier)}`}
      footer={
        <OtpMessage tone="info">
          Codes expire after 10 minutes and are sent only to the verified email on your account. Never share your code.
        </OtpMessage>
      }
    >
      {infoMessage && <OtpMessage tone="info">{infoMessage}</OtpMessage>}
      {errorMessage && <OtpMessage>{errorMessage}</OtpMessage>}

      <OtpInput
        value={code}
        onChangeText={(value) => {
          setCode(normalizeOtpInput(value));
          setErrorMessage(null);
        }}
        onSubmitEditing={onSubmit}
        inputRef={otpRef}
        disabled={Boolean(resetGrant)}
        verifying={verifying}
        error={errorMessage}
      />

      <AuthButton
        title={verifying ? 'Verifying' : 'Verify code'}
        loading={verifying}
        disabled={verifying || resending || Boolean(resetGrant)}
        onPress={onSubmit}
      />

      <AuthButton
        variant="secondary"
        title={cooldown > 0 ? `Resend code (${cooldown}s)` : 'Resend code'}
        loading={resending}
        disabled={resending || verifying || cooldown > 0 || Boolean(resetGrant)}
        onPress={onResend}
      />

      <AuthTextButton label="Use a different account" href="/(auth)/forgot-password" />
    </OtpScreen>
  );
}

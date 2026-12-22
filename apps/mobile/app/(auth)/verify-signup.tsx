import { Alert, type TextInputInstance } from "react-native";
import { useEffect, useRef, useState } from "react";
import { router } from "expo-router";
import {
  AuthBrand,
  AuthButton,
  AuthLoading,
  AuthScreen,
  AuthTextButton,
} from "../../src/components/auth/AuthUI";
import {
  OtpInput,
  OtpMessage,
  OtpScreen,
} from "../../src/components/auth/OtpUI";
import {
  createSignupService,
  mapResendResult,
  mapVerifyResult,
  type SignupActions,
} from "../../src/lib/signup";
import { createSignupPost } from "../../src/lib/signup-http";
import { session } from "../../src/lib/session";
import {
  isOtpComplete,
  maskOtpDestination,
  normalizeOtpInput,
} from "../../src/lib/otp";
import {
  createSignupStorage,
  loadVerifyContext,
  resendCooldownRemaining,
  type PendingSignupRecord,
  type SignupStorage as SignupStorageAdapter,
} from "../../src/lib/signup-storage";

type VerifyScreenServiceDeps = {
  post?: SignupActions["post"];
  storage?: SignupStorageAdapter;
};

export function createVerifyScreenService(deps: VerifyScreenServiceDeps = {}) {
  const baseStorage = deps.storage ?? createSignupStorage();
  const saveSessionToken = baseStorage.saveSessionToken.bind(baseStorage);
  const storage: SignupStorageAdapter = {
    ...baseStorage,
    saveSessionToken: async (token, user) => {
      await saveSessionToken(token);
      const u =
        user &&
        typeof user === "object" &&
        typeof (user as { id?: unknown }).id === "string"
          ? (user as { id: string } & Record<string, unknown>)
          : null;
      session.establish(token, u);
    },
  };
  const service = createSignupService({
    ...storage,
    post: deps.post ?? createSignupPost(),
  });
  return { service, storage };
}

const { service: signupService, storage: signupStorage } =
  createVerifyScreenService();

export default function VerifySignupScreen() {
  const [record, setRecord] = useState<PendingSignupRecord | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [loginRequired, setLoginRequired] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const verifyRef = useRef(false);
  const resendRef = useRef(false);
  const otpRef = useRef<TextInputInstance | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const result = await loadVerifyContext({
        service: signupService,
        storage: signupStorage,
      });
      if (!active) return;
      if (result.kind === "ready") setRecord(result.record);
      else if (result.kind === "authenticated") router.replace("/(tabs)");
      else if (result.kind === "failed") setLoadFailed(true);
      else router.replace("./signup");
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!record || record.pending.kind !== "accepted") {
      setCooldown(0);
      return;
    }
    const update = () =>
      setCooldown(resendCooldownRemaining(record.updatedAt, Date.now()));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [record]);

  const startOver = async () => {
    try {
      const cleared = await signupService.clearPending();
      if (!cleared) {
        Alert.alert(
          "Could not start over",
          "We could not clear the saved signup. Please retry.",
        );
        return;
      }
      router.replace("./signup");
    } catch {
      Alert.alert(
        "Could not start over",
        "We could not clear the saved signup. Please retry.",
      );
    }
  };

  const onSubmit = async () => {
    if (verifyRef.current) return;
    if (!isOtpComplete(code)) {
      setErrorMessage("Enter the 6-digit code.");
      otpRef.current?.focus();
      return;
    }
    verifyRef.current = true;
    setVerifying(true);
    setErrorMessage(null);
    setLoginRequired(false);
    try {
      const outcome = mapVerifyResult(await signupService.verify({ code }));
      if (outcome.kind === "success") {
        if (outcome.cleanupFailed)
          await signupService.clearPending().catch(() => false);
        router.replace("/(tabs)");
        return;
      }
      if (outcome.kind === "sessionPersistenceFailed") {
        setCode("");
        otpRef.current?.focus();
        setInfoMessage(outcome.message);
        setLoginRequired(true);
        return;
      }
      if (outcome.kind === "restart") {
        Alert.alert("Verification unavailable", outcome.message, [
          { text: "Cancel" },
          { text: "Start over", onPress: startOver },
        ]);
        return;
      }
      setErrorMessage(outcome.message);
    } finally {
      setVerifying(false);
      verifyRef.current = false;
    }
  };

  const onResend = async () => {
    if (resendRef.current || cooldown > 0) return;
    resendRef.current = true;
    setResending(true);
    setErrorMessage(null);
    try {
      const outcome = mapResendResult(await signupService.resend());
      if (outcome.kind === "restart") {
        Alert.alert("Verification unavailable", outcome.message, [
          { text: "Cancel" },
          { text: "Start over", onPress: startOver },
        ]);
        return;
      }
      setInfoMessage(outcome.message);
      try {
        setRecord(await signupStorage.loadPendingRecord());
      } catch {
        setInfoMessage(null);
        setErrorMessage(
          "We could not refresh your signup after resending. Please retry.",
        );
      }
    } finally {
      setResending(false);
      resendRef.current = false;
    }
  };

  if (loading) {
    return (
      <AuthScreen>
        <AuthBrand />
        <AuthLoading label="Checking your signup" />
      </AuthScreen>
    );
  }

  if (loadFailed || !record) {
    return (
      <OtpScreen
        backHref="/(auth)/signup"
        backLabel="Back to sign up"
        title="Signup unavailable"
        subtitle="We could not restore your pending signup on this device. Start again to continue."
      >
        <AuthButton title="Start over" onPress={startOver} />
      </OtpScreen>
    );
  }

  const deliveryUnavailable = record.pending.kind === "delivery-failed";
  const destination =
    record.pending.kind === "accepted"
      ? record.pending.channel === "email"
        ? record.pending.email
        : record.pending.phone
      : (record.pending.email ?? record.pending.phone);
  const maskedDestination = destination
    ? maskOtpDestination(destination)
    : null;

  return (
    <OtpScreen
      backHref="/(auth)/signup"
      backLabel="Back to sign up"
      title="Check your inbox"
      subtitle={
        deliveryUnavailable
          ? "We couldn't deliver a code. Request a new one to continue"
          : "We sent a 6-digit code to your account"
      }
      destination={deliveryUnavailable ? null : maskedDestination}
      footer={
        <OtpMessage tone="info">
          Codes expire after 10 minutes. Never share your code with anyone.
        </OtpMessage>
      }
    >
      {infoMessage && <OtpMessage tone="info">{infoMessage}</OtpMessage>}
      {errorMessage && <OtpMessage>{errorMessage}</OtpMessage>}

      {loginRequired && (
        <AuthButton
          title="Sign in with password"
          onPress={() => router.replace("/(auth)/login")}
        />
      )}

      <OtpInput
        value={code}
        onChangeText={(value) => {
          setCode(normalizeOtpInput(value));
          setErrorMessage(null);
        }}
        onSubmitEditing={onSubmit}
        inputRef={otpRef}
        disabled={deliveryUnavailable || loginRequired}
        verifying={verifying}
        error={errorMessage}
      />

      <AuthButton
        title={verifying ? "Verifying" : "Verify code"}
        loading={verifying}
        disabled={
          verifying || resending || deliveryUnavailable || loginRequired
        }
        onPress={onSubmit}
      />

      <AuthButton
        variant="secondary"
        title={cooldown > 0 ? `Resend code (${cooldown}s)` : "Resend code"}
        loading={resending}
        disabled={resending || verifying || cooldown > 0 || loginRequired}
        onPress={onResend}
      />

      <AuthTextButton label="Use a different account" onPress={startOver} />
    </OtpScreen>
  );
}

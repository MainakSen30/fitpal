import { View, StyleSheet, Alert, type TextInputInstance } from "react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { router } from "expo-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  AuthBrand,
  AuthButton,
  AuthChannelChoice,
  AuthField,
  AuthFooter,
  AuthHeading,
  AuthPasswordField,
  AuthPhoneField,
  AuthScreen,
} from "../../src/components/auth/AuthUI";
import { ScreenEntrance } from "../../src/components/ui/ScreenEntrance";
import {
  createSignupService,
  mapSignupResult,
  signupSchema,
  toRegisterInput,
  type SignupActions,
  type SignupFormValues,
  type SignupScreenOutcome,
} from "../../src/lib/signup";
import { createSignupPost } from "../../src/lib/signup-http";
import {
  createSignupStorage,
  type SignupStorage as SignupStorageAdapter,
} from "../../src/lib/signup-storage";
import { spacing } from "../../src/theme/tokens";

type SignupScreenServiceDeps = {
  post?: SignupActions["post"];
  storage?: SignupStorageAdapter;
};

export function createSignupScreenService(deps: SignupScreenServiceDeps = {}) {
  const storage = deps.storage ?? createSignupStorage();
  const service = createSignupService({
    ...storage,
    post: deps.post ?? createSignupPost(),
  });
  return { service, storage };
}

export default function SignupScreen() {
  const { service: signupService, storage: signupStorage } = useMemo(
    () => createSignupScreenService(),
    [],
  );
  const [loading, setLoading] = useState(false);
  const submittingRef = useRef(false);
  const passwordRef = useRef<TextInputInstance>(null);
  const emailRef = useRef<TextInputInstance>(null);
  const phoneRef = useRef<TextInputInstance>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<SignupFormValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { countryCode: "", phone: "", verificationChannel: "email" },
  });

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await signupStorage.loadSessionToken();
        if (!active) return;
        if (token) {
          router.replace("/(tabs)");
          return;
        }
        const pending = await signupService.loadPending();
        if (active && pending.kind === "loaded")
          router.replace("./verify-signup");
      } catch {
        if (active) {
          Alert.alert(
            "Signup unavailable",
            "We could not check for an existing signup. Please retry.",
          );
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [signupService, signupStorage]);

  const applyOutcome = async (outcome: SignupScreenOutcome) => {
    if (outcome.kind === "verify") {
      router.replace("./verify-signup");
      return;
    }
    if (outcome.kind === "recover") {
      Alert.alert("Signup not saved", outcome.message, [
        { text: "Not now" },
        {
          text: "Retry",
          onPress: async () => {
            const saved = await signupService.persistPending(outcome.pending);
            if (saved) router.replace("./verify-signup");
            else
              Alert.alert(
                "Still not saved",
                "We still could not save this signup. Please try again later.",
              );
          },
        },
      ]);
      return;
    }
    Alert.alert("Registration failed", outcome.message);
  };

  const onSubmit = async (data: SignupFormValues) => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLoading(true);
    try {
      await applyOutcome(
        mapSignupResult(await signupService.register(toRegisterInput(data))),
      );
    } finally {
      setLoading(false);
      submittingRef.current = false;
    }
  };

  return (
    <AuthScreen>
      <ScreenEntrance>
        <AuthBrand />
        <AuthHeading
          title="Create your FitPal account"
          subtitle="Keep every set, rep and routine in one place."
        />
      </ScreenEntrance>

      <ScreenEntrance delay={80}>
        <View style={styles.form}>
          <Controller
            control={control}
            name="name"
            render={({ field: { onChange, value, onBlur } }) => (
              <AuthField
                label="Full name"
                placeholder="Ada Lovelace"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="words"
                autoComplete="name"
                returnKeyType="next"
                onSubmitEditing={() => emailRef.current?.focus()}
                error={errors.name?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, value, onBlur } }) => (
              <AuthField
                inputRef={emailRef}
                label="Email"
                placeholder="you@example.com"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                returnKeyType="next"
                onSubmitEditing={() => phoneRef.current?.focus()}
                error={errors.email?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="countryCode"
            render={({
              field: { value: countryCode, onChange: onCountryChange },
            }) => (
              <Controller
                control={control}
                name="phone"
                render={({ field: { onChange, value, onBlur } }) => (
                  <AuthPhoneField
                    inputRef={phoneRef}
                    countryCode={countryCode}
                    onCountryChange={onCountryChange}
                    phone={value}
                    onPhoneChange={onChange}
                    onBlur={onBlur}
                    onSubmitEditing={() => passwordRef.current?.focus()}
                    error={errors.countryCode?.message ?? errors.phone?.message}
                  />
                )}
              />
            )}
          />

          <Controller
            control={control}
            name="verificationChannel"
            render={({ field: { onChange, value } }) => (
              <AuthChannelChoice value={value} onChange={onChange} />
            )}
          />

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, value, onBlur } }) => (
              <AuthPasswordField
                inputRef={passwordRef}
                placeholder="At least 8 characters"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="none"
                autoComplete="new-password"
                returnKeyType="done"
                onSubmitEditing={() => {
                  handleSubmit(onSubmit)();
                }}
                error={errors.password?.message}
              />
            )}
          />

          <AuthButton
            title={loading ? "Creating account" : "Create account"}
            loading={loading}
            onPress={handleSubmit(onSubmit)}
            style={styles.primary}
          />
        </View>
      </ScreenEntrance>

      <ScreenEntrance delay={160}>
        <AuthFooter
          prompt="Already have an account?"
          action="Sign in"
          href="/(auth)/login"
        />
      </ScreenEntrance>
    </AuthScreen>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 20,
    marginTop: spacing.xl,
  },
  primary: {
    marginTop: spacing.sm,
  },
});

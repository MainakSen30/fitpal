import type React from "react";
import { useMemo, useState, type RefObject } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type TextInputInstance,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, type Href } from "expo-router";
import { ChevronDown, Eye, EyeOff } from "lucide-react-native";
import {
  countries,
  findCountryByCode,
  type Country,
} from "../../lib/countries";
import {
  borderWidths,
  componentSizes,
  fontFamilies,
  hardShadow,
  radii,
  spacing,
  useReducedMotion,
  useTheme,
} from "../../theme";
import { Button, Divider, Heading, Input, Screen, Text } from "../primitives";
import { BrandLogo } from "../ui/BrandLogo";

export function AuthScreen({ children }: { children: React.ReactNode }) {
  return (
    <Screen
      keyboardAvoiding
      contentContainerStyle={styles.screenContent}
      scrollViewProps={{ keyboardDismissMode: "on-drag" }}
    >
      <View style={styles.content}>{children}</View>
    </Screen>
  );
}

export function AuthBrand() {
  return <BrandLogo size={36} />;
}

export function AuthLoading({ label = "Loading" }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View
      style={styles.loading}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <ActivityIndicator size="small" color={colors.textPrimary} />
      <Text variant="bodySmall" tone="secondary">
        {label}
      </Text>
    </View>
  );
}

export function AuthHeading({
  title,
  subtitle,
}: { title: string; subtitle: string }) {
  return (
    <View style={styles.heading}>
      <Heading variant="headline">{title}</Heading>
      <Text variant="body" tone="secondary" style={styles.subtitle}>
        {subtitle}
      </Text>
    </View>
  );
}

export interface AuthFieldProps {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  keyboardType?: TextInputProps["keyboardType"];
  autoCapitalize?: TextInputProps["autoCapitalize"];
  autoComplete?: TextInputProps["autoComplete"];
  returnKeyType?: TextInputProps["returnKeyType"];
  onSubmitEditing?: TextInputProps["onSubmitEditing"];
  inputRef?: RefObject<TextInputInstance | null>;
  error?: string;
  secureTextEntry?: boolean;
  leftAccessory?: React.ReactNode;
  rightAccessory?: React.ReactNode;
}

export function AuthField({
  label,
  value,
  onChangeText,
  onBlur,
  placeholder,
  keyboardType,
  autoCapitalize,
  autoComplete,
  returnKeyType,
  onSubmitEditing,
  inputRef,
  error,
  secureTextEntry = false,
  leftAccessory,
  rightAccessory,
}: AuthFieldProps) {
  return (
    <Input
      label={label}
      value={value}
      onChangeText={onChangeText}
      onBlur={onBlur}
      placeholder={placeholder}
      keyboardType={keyboardType}
      autoCapitalize={autoCapitalize}
      autoComplete={autoComplete}
      returnKeyType={returnKeyType}
      onSubmitEditing={onSubmitEditing}
      inputRef={inputRef}
      error={error}
      secureTextEntry={secureTextEntry}
      leftAccessory={leftAccessory}
      rightAccessory={rightAccessory}
      autoCorrect={false}
    />
  );
}

export function AuthPasswordField({
  label = "Password",
  ...props
}: Omit<AuthFieldProps, "label" | "secureTextEntry" | "rightAccessory"> & {
  label?: string;
}) {
  const [visible, setVisible] = useState(false);
  const { colors } = useTheme();

  return (
    <AuthField
      {...props}
      label={label}
      secureTextEntry={!visible}
      rightAccessory={
        <Pressable
          style={styles.eyeButton}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={visible ? "Hide password" : "Show password"}
          onPress={() => setVisible((current) => !current)}
        >
          {visible ? (
            <EyeOff size={18} color={colors.textSecondary} strokeWidth={1.5} />
          ) : (
            <Eye size={18} color={colors.textSecondary} strokeWidth={1.5} />
          )}
        </Pressable>
      }
    />
  );
}

export function AuthPhoneField({
  countryCode,
  onCountryChange,
  phone,
  onPhoneChange,
  inputRef,
  onBlur,
  onSubmitEditing,
  error,
}: {
  countryCode: string;
  onCountryChange: (code: string) => void;
  phone: string;
  onPhoneChange: (value: string) => void;
  inputRef?: RefObject<TextInputInstance | null>;
  onBlur?: () => void;
  onSubmitEditing?: TextInputProps["onSubmitEditing"];
  error?: string;
}) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selected = findCountryByCode(countryCode);

  const filteredCountries = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return countries;
    return countries.filter(
      (country) =>
        country.name.toLowerCase().includes(needle) ||
        country.code.toLowerCase().includes(needle) ||
        country.dialCode.includes(needle),
    );
  }, [query]);

  const chooseCountry = (country: Country) => {
    onCountryChange(country.code);
    setQuery("");
    setPickerOpen(false);
  };

  return (
    <>
      <Input
        label="Phone"
        accessibilityLabel={error ? `Phone, ${error}` : "Phone"}
        value={phone}
        onChangeText={(value) => onPhoneChange(value.replace(/\D/g, ""))}
        onBlur={onBlur}
        placeholder={selected ? "Phone number" : "Choose country first"}
        keyboardType="phone-pad"
        autoComplete="tel-national"
        returnKeyType="next"
        onSubmitEditing={onSubmitEditing}
        inputRef={inputRef}
        editable={Boolean(selected)}
        error={error}
        autoCorrect={false}
        leftAccessory={
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                selected
                  ? `Country ${selected.name}, calling code ${selected.dialCode}. Change country`
                  : "Choose your country"
              }
              onPress={() => setPickerOpen(true)}
              style={styles.countryButton}
            >
              <Text variant="label">
                {selected ? `${selected.code} ${selected.dialCode}` : "Country"}
              </Text>
              <ChevronDown
                size={18}
                color={colors.textSecondary}
                strokeWidth={1.5}
              />
            </Pressable>
            <Divider
              orientation="vertical"
              style={[
                styles.countryDivider,
                { backgroundColor: colors.divider },
              ]}
            />
          </>
        }
      />

      <Modal
        visible={pickerOpen}
        animationType={reduceMotion ? "none" : "fade"}
        onRequestClose={() => setPickerOpen(false)}
        transparent
      >
        <SafeAreaView
          style={[styles.pickerBackdrop, { backgroundColor: colors.overlay }]}
          edges={["top", "bottom"]}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={styles.pickerShell}
          >
            <View
              style={[
                styles.pickerSheet,
                {
                  backgroundColor: colors.surface1,
                  borderColor: colors.borderStrong,
                },
              ]}
            >
              <View style={styles.pickerHeader}>
                <Heading variant="subtitle">Choose country</Heading>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => setPickerOpen(false)}
                  style={styles.pickerDoneButton}
                >
                  <Text variant="label" tone="link">
                    Done
                  </Text>
                </Pressable>
              </View>
              <Input
                autoFocus
                autoCapitalize="none"
                autoCorrect={false}
                value={query}
                onChangeText={setQuery}
                placeholder="Search country or code"
                returnKeyType="search"
                accessibilityLabel="Search countries"
                containerStyle={styles.pickerSearch}
              />
              <FlatList
                data={filteredCountries}
                keyExtractor={(item) => item.code}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={styles.pickerList}
                renderItem={({ item }) => {
                  const active = item.code === countryCode;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => chooseCountry(item)}
                      style={({ pressed }) => [
                        styles.countryRow,
                        {
                          borderBottomColor: colors.divider,
                          backgroundColor: active
                            ? colors.surface2
                            : "transparent",
                        },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        variant="body"
                        tone={active ? "primary" : "secondary"}
                      >
                        {item.name}
                      </Text>
                      <Text
                        variant="bodySmall"
                        tone={active ? "primary" : "muted"}
                      >
                        {item.dialCode}
                      </Text>
                    </Pressable>
                  );
                }}
                ListEmptyComponent={
                  <Text
                    variant="bodySmall"
                    tone="muted"
                    style={styles.pickerEmpty}
                  >
                    No countries found
                  </Text>
                }
              />
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

export interface AuthButtonProps {
  title: string;
  onPress?: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: "primary" | "secondary";
  icon?: React.ReactNode;
  style?: ViewStyle;
}

export function AuthButton({
  title,
  onPress,
  loading = false,
  disabled = false,
  variant = "primary",
  icon,
  style,
}: AuthButtonProps) {
  return (
    <Button
      title={title}
      onPress={onPress}
      loading={loading}
      disabled={disabled}
      variant={variant}
      icon={icon}
      fullWidth
      style={style}
    />
  );
}

export function AuthDivider() {
  return (
    <View style={styles.divider}>
      <Divider style={styles.dividerLine} />
      <Text variant="label" tone="muted">
        or
      </Text>
      <Divider style={styles.dividerLine} />
    </View>
  );
}

export function AuthTextButton({
  label,
  onPress,
  href,
}: {
  label: string;
  onPress?: () => void;
  href?: Href;
}) {
  const { colors } = useTheme();
  const button = (
    <Pressable
      hitSlop={8}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.textButton, pressed && styles.pressed]}
    >
      <Text
        variant="bodySmall"
        tone="link"
        style={[styles.link, { textDecorationColor: colors.link }]}
      >
        {label}
      </Text>
    </Pressable>
  );
  return href ? (
    <Link href={href} asChild>
      {button}
    </Link>
  ) : (
    button
  );
}

export function AuthFooter({
  prompt,
  action,
  href,
}: {
  prompt: string;
  action: string;
  href: Href;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.footer}>
      <Text variant="bodySmall" tone="secondary">
        {prompt}
      </Text>
      <Link href={href} asChild>
        <Pressable
          hitSlop={8}
          accessibilityRole="link"
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text
            variant="bodySmall"
            tone="link"
            style={[styles.link, { textDecorationColor: colors.link }]}
          >
            {action}
          </Text>
        </Pressable>
      </Link>
    </View>
  );
}

export function AuthChannelChoice({
  value,
  onChange,
}: {
  value: "email" | "sms";
  onChange: (channel: "email" | "sms") => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Text variant="label">Verify code via</Text>
      <View style={styles.choiceRow}>
        {(["email", "sms"] as const).map((channel) => {
          const active = value === channel;
          return (
            <Pressable
              key={channel}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onChange(channel)}
              style={({ pressed }) => [
                styles.choice,
                {
                  backgroundColor: active
                    ? colors.accentPrimary
                    : colors.surface1,
                  borderColor: colors.borderStrong,
                },
                active ? hardShadow("sm", colors.shadow) : null,
                pressed && styles.pressed,
              ]}
            >
              <Text
                variant="label"
                style={{
                  color: active ? colors.onAccentPrimary : colors.textSecondary,
                }}
              >
                {channel === "email" ? "Email" : "SMS"}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screenContent: {
    flexGrow: 1,
    paddingTop: spacing[6],
  },
  content: {
    width: "100%",
    maxWidth: 440,
    alignSelf: "center",
    paddingBottom: spacing[8],
  },
  loading: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
    marginTop: spacing[8],
  },
  heading: {
    marginTop: spacing[6],
  },
  subtitle: {
    marginTop: spacing[2],
  },
  field: {
    gap: spacing[2],
  },
  eyeButton: {
    width: componentSizes.touchTarget,
    height: componentSizes.touchTarget,
    alignItems: "center",
    justifyContent: "center",
    marginRight: -spacing[2],
  },
  countryButton: {
    minHeight: componentSizes.touchTarget,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[1],
    paddingHorizontal: spacing[2],
  },
  countryDivider: {
    height: spacing[6],
  },
  pickerBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
  },
  pickerShell: {
    maxHeight: "82%",
  },
  pickerSheet: {
    borderTopWidth: borderWidths.card,
    paddingBottom: spacing[4],
    flexShrink: 1,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing[6],
    paddingTop: spacing[5],
    paddingBottom: spacing[4],
  },
  pickerDoneButton: {
    minHeight: componentSizes.touchTarget,
    justifyContent: "center",
    paddingLeft: spacing[4],
  },
  pickerSearch: {
    marginHorizontal: spacing[6],
    marginBottom: spacing[3],
  },
  pickerList: {
    paddingHorizontal: spacing[6],
  },
  countryRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing[4],
    minHeight: componentSizes.controlHeight.md,
    borderBottomWidth: 1,
    paddingHorizontal: spacing[2],
  },
  pickerEmpty: {
    paddingVertical: spacing[8],
    textAlign: "center",
  },
  pressed: {
    opacity: 0.7,
  },
  divider: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[4],
    marginVertical: spacing[1],
  },
  dividerLine: {
    flex: 1,
  },
  textButton: {
    alignSelf: "flex-start",
    minHeight: componentSizes.touchTarget,
    justifyContent: "center",
  },
  link: {
    fontFamily: fontFamilies.body.medium,
    textDecorationLine: "underline",
  },
  footer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: spacing[1],
    marginTop: spacing[6],
  },
  choiceRow: {
    flexDirection: "row",
    gap: spacing[2],
  },
  choice: {
    flex: 1,
    minHeight: componentSizes.controlHeight.sm,
    borderWidth: borderWidths.control,
    borderRadius: radii.none,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing[3],
  },
});

type ConfirmationButton = { text: string; style?: 'cancel'; onPress?: () => void };
type AlertLike = (title: string, message: string, buttons: ConfirmationButton[]) => void;

/**
 * Explicit opt-in confirmation. Cancel carries no handler, so dismissing the
 * dialog provisions nothing; only Enable runs the save.
 */
export function confirmOfflineRecovery(alert: AlertLike, enable: () => void): void {
  alert(
    'Enable offline recovery?',
    'FitPal will use your device biometrics to protect a saved recovery permission for this workout. Your workout draft stays on this device and is not encrypted by this setting. Offline access is not available in this version yet.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Enable', onPress: enable },
    ],
  );
}
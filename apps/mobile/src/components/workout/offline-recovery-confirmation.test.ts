import { describe, expect, it } from 'bun:test';
import { confirmOfflineRecovery } from './offline-recovery-confirmation';

type Button = { text: string; style?: string; onPress?: () => void };

function show() {
  let buttons: Button[] = [];
  let enableCalls = 0;
  confirmOfflineRecovery(
    (_title, _message, nextButtons) => {
      buttons = nextButtons;
    },
    () => {
      enableCalls += 1;
    },
  );
  return { buttons, enableCalls: () => enableCalls };
}

describe('confirmOfflineRecovery', () => {
  it('does not provision when the confirmation is cancelled', () => {
    const { buttons, enableCalls } = show();
    const cancel = buttons.find((button) => button.text === 'Cancel');
    expect(cancel?.onPress).toBeUndefined();
    cancel?.onPress?.();
    expect(enableCalls()).toBe(0);
  });

  it('provisions only from the explicit Enable button', () => {
    const { buttons, enableCalls } = show();
    buttons.find((button) => button.text === 'Enable')?.onPress?.();
    expect(enableCalls()).toBe(1);
  });
});
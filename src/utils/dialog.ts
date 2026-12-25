import { Alert, Platform } from 'react-native';

interface BrowserDialogs {
  alert?: (message: string) => void;
  confirm?: (message: string) => boolean;
}

function browserDialogs(): BrowserDialogs {
  return globalThis as BrowserDialogs;
}

/** Show a message with an OK button. Uses the browser dialog on web. */
export function notify(title: string, message?: string): void {
  if (Platform.OS === 'web') {
    browserDialogs().alert?.(message ? `${title}\n\n${message}` : title);
    return;
  }
  Alert.alert(title, message);
}

/** Ask a yes/no question. Resolves to true when the user confirms. */
export function confirm(
  title: string,
  message: string,
  confirmLabel: string,
  destructive = false,
): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(browserDialogs().confirm?.(`${title}\n\n${message}`) ?? false);
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        {
          text: confirmLabel,
          style: destructive ? 'destructive' : 'default',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

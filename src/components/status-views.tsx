import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { IconButton } from '@/components/icon-button';
import { Colors, FontSize, Spacing } from '@/constants/theme';

export function LoadingView() {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={Colors.accent} />
    </View>
  );
}

interface ErrorViewProps {
  message?: string;
  onRetry: () => void;
}

export function ErrorView({ message, onRetry }: ErrorViewProps) {
  return (
    <View style={styles.center}>
      <Text style={styles.errorText}>Could not load this list.{message ? `\n${message}` : ''}</Text>
      <IconButton
        icon="refresh"
        label="Try again"
        onPress={onRetry}
        variant="primary"
        style={styles.retryButton}
      />
    </View>
  );
}

export function EmptyView({ message }: { message: string }) {
  return (
    <View style={styles.center}>
      <Text style={styles.emptyText}>{message}</Text>
    </View>
  );
}

interface ListFooterProps {
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

/** Footer for lists that load more pages in the background. */
export function ListFooter({ loading, error, onRetry }: ListFooterProps) {
  if (error) {
    return (
      <Pressable style={styles.footer} onPress={onRetry}>
        <Text style={styles.footerError}>Could not load more items. Tap to try again.</Text>
      </Pressable>
    );
  }
  if (!loading) return null;
  return (
    <View style={styles.footer}>
      <ActivityIndicator color={Colors.accent} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.xl,
  },
  errorText: {
    color: '#FF9A9D',
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
  },
  emptyText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: Spacing.lg,
  },
  footer: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
  },
  footerError: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
  },
});

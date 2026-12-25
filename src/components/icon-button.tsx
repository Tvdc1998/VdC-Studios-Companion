import { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Colors, Radius } from '@/constants/theme';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

export type IconButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type IconButtonSize = 'sm' | 'md' | 'lg';

interface IconButtonProps {
  icon: MaterialIconName;
  /** Screen reader text. Icon-only buttons have no visible words. */
  label: string;
  onPress: () => void;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  disabled?: boolean;
  busy?: boolean;
  /** Icon color. Defaults to the color of the variant. */
  color?: string;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
}

const SIZES: Record<IconButtonSize, { box: number; icon: number }> = {
  sm: { box: 36, icon: 19 },
  md: { box: 44, icon: 22 },
  lg: { box: 48, icon: 24 },
};

/** Round button with only an icon. The label is for screen readers. */
export function IconButton({
  icon,
  label,
  onPress,
  variant = 'secondary',
  size = 'md',
  disabled = false,
  busy = false,
  color,
  iconSize,
  style,
}: IconButtonProps) {
  const dims = SIZES[size];
  const iconColor =
    color ??
    (variant === 'primary'
      ? '#FFFFFF'
      : variant === 'danger'
        ? Colors.danger
        : variant === 'ghost'
          ? Colors.textSecondary
          : Colors.text);

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      hitSlop={variant === 'ghost' ? 8 : 4}
      style={({ pressed }) => [
        styles.base,
        { width: dims.box, height: dims.box, borderRadius: Radius.pill },
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'danger' && styles.danger,
        variant === 'ghost' && styles.ghost,
        pressed && styles.pressed,
        (disabled || busy) && styles.disabled,
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      {busy ? (
        <ActivityIndicator size="small" color={iconColor} />
      ) : (
        <MaterialIcons name={icon} size={iconSize ?? dims.icon} color={iconColor} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  primary: {
    backgroundColor: Colors.accent,
  },
  secondary: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
  },
  danger: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
  },
  ghost: {
    backgroundColor: 'transparent',
  },
  pressed: {
    opacity: 0.7,
  },
  disabled: {
    opacity: 0.5,
  },
});

import { MaterialIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';

import { Colors } from '@/constants/theme';

interface HeaderMenuButtonProps {
  onPress: () => void;
  label?: string;
}

/** Three-dot button for the screen header. Opens the item menu. */
export function HeaderMenuButton({ onPress, label = 'Options' }: HeaderMenuButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={12}
      style={styles.button}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <MaterialIcons name="more-vert" size={24} color={Colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    paddingHorizontal: 4,
  },
});

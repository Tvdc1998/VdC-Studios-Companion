import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors } from '@/constants/theme';

export const ALPHABET_RAIL_WIDTH = 24;

interface AlphabetRailProps {
  letters: string[];
  onSelect: (letter: string) => void;
}

/** The A–Z strip on the right edge of an alphabetical list. */
export function AlphabetRail({ letters, onSelect }: AlphabetRailProps) {
  if (letters.length < 2) return null;
  return (
    <View style={styles.rail} pointerEvents="box-none">
      {letters.map((letter) => (
        <Pressable
          key={letter}
          onPress={() => onSelect(letter)}
          hitSlop={{ top: 2, bottom: 2, left: 10, right: 6 }}
          style={styles.letterButton}
          accessibilityRole="button"
          accessibilityLabel={`Jump to ${letter}`}
        >
          <Text style={styles.letter}>{letter}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  rail: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: ALPHABET_RAIL_WIDTH,
    justifyContent: 'center',
    alignItems: 'center',
  },
  letterButton: {
    minWidth: 22,
    paddingVertical: 2.5,
    alignItems: 'center',
  },
  letter: {
    color: Colors.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
});

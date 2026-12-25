import { useLocalSearchParams } from 'expo-router';

import { ImageEditor } from '@/features/images/image-editor';

/** Edit images of an item: current images, online images and upload. */
export default function ImagesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ImageEditor key={id} itemId={id} />;
}

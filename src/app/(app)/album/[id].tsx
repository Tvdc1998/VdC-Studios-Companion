import { useLocalSearchParams } from 'expo-router';

import { AlbumDetail } from '@/features/detail/album-detail';

/** Album detail: cover, info and the track list. */
export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <AlbumDetail albumId={id} />;
}

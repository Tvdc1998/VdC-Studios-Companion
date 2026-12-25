import { useLocalSearchParams } from 'expo-router';

import { SeriesDetail } from '@/features/detail/series-detail';

/** Series detail: seasons, episodes and the episode menu. */
export default function SeriesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SeriesDetail seriesId={id} />;
}

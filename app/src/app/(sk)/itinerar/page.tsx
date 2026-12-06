// Plánovač výletu (SK, T4-18). Obsah je v ItineraryView, ktorý zdieľa aj /en/itinerary/.
import ItineraryView, { itineraryMetadata } from '@/components/views/ItineraryView';

export const metadata = itineraryMetadata('sk');

export default function ItineraryPage() {
  return <ItineraryView locale="sk" />;
}

// Trip planner (EN, T4-18). Shares ItineraryView with /itinerar/.
import ItineraryView, { itineraryMetadata } from '@/components/views/ItineraryView';

export const metadata = itineraryMetadata('en');

export default function ItineraryPageEn() {
  return <ItineraryView locale="en" />;
}

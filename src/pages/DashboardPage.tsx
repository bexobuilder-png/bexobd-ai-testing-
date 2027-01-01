import { useQuery } from '@tanstack/react-query';
import DashboardLayout from '../components/dashboard/DashboardLayout';
import Slider from '../components/dashboard/Slider';
import AnnouncementTicker from '../components/dashboard/AnnouncementTicker';
import ServiceGrid from '../components/dashboard/ServiceGrid';
import { QUERY_KEYS } from '../lib/queryClient';
import { getSliders, getCachedSliders } from '../lib/sliderService';
import { getSiteAnnouncement, getCachedAnnouncement } from '../lib/siteAnnouncementService';
import { getSiteSocialSettings, DEFAULT_SITE_SETTINGS } from '../lib/siteSettingsService';

export default function DashboardPage() {
  // Warm & coordinate shared dashboard query keys so widgets & route transitions share cached entries without concurrent duplicate fetches
  useQuery({
    queryKey: QUERY_KEYS.homeSliders,
    queryFn: () => getSliders(false),
    placeholderData: () => getCachedSliders(),
  });

  useQuery({
    queryKey: QUERY_KEYS.siteAnnouncement,
    queryFn: () => getSiteAnnouncement(false),
    placeholderData: () => getCachedAnnouncement(),
  });

  useQuery({
    queryKey: QUERY_KEYS.siteSocialSettings,
    queryFn: getSiteSocialSettings,
    placeholderData: DEFAULT_SITE_SETTINGS,
  });

  return (
    <DashboardLayout>
      <div className="w-full max-w-[1320px] mx-auto space-y-3 sm:space-y-4">
        {/* 1. Hero Promo Slider */}
        <Slider />

        {/* Dynamic & Editable Marquee Announcement Bar */}
        <AnnouncementTicker />

        {/* 2. Service & Shortcut Grid Matrix */}
        <ServiceGrid />
      </div>
    </DashboardLayout>
  );
}

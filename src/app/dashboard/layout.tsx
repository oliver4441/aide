import Sidebar from "@/components/Sidebar";
import DashboardMain from "@/components/DashboardMain";
import DashboardInit from "@/components/DashboardInit";
import BusinessGate from "@/components/BusinessGate";
import HelpWidget from "@/components/help/HelpWidget";
import OnboardingFlow from "@/components/onboarding/OnboardingFlow";
import ReviewPrompt from "@/components/reviews/ReviewPrompt";
import InstallPrompt from "@/components/pwa/InstallPrompt";
import UpdatePrompt from "@/components/pwa/UpdatePrompt";
import BackgroundSync from "@/components/pwa/BackgroundSync";
import NotificationPermissionPrompt from "@/components/notifications/NotificationPermissionPrompt";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-transparent">
      <DashboardInit />
      <BackgroundSync />
      <OnboardingFlow />
      <BusinessGate />
      <Sidebar />
      <DashboardMain>{children}</DashboardMain>
      <HelpWidget />
      <ReviewPrompt />
      <InstallPrompt />
      <UpdatePrompt />
      <NotificationPermissionPrompt />
    </div>
  );
}

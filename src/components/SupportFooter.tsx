import { useBranding } from '../context/BrandingContext';
import { FestiveSectionDivider } from './ChristmasAtmosphere';
import { AdPlacementSlot } from './CustomAdUnit';

export function SupportFooter() {
  const { branding } = useBranding();

  return (
    <footer className="xmas-frost-rim bg-surface border-t border-subtle px-2.5 sm:px-4 md:px-8 pt-4 sm:pt-7 pb-[calc(3.75rem+env(safe-area-inset-bottom,0px))] md:pb-8 mt-6 sm:mt-12">
      <AdPlacementSlot placement="footer_banner" className="max-w-6xl mx-auto mb-4 sm:mb-6" />
      <FestiveSectionDivider className="max-w-6xl mx-auto mb-3 sm:mb-4" />
      <div className="max-w-6xl mx-auto">
        <div className="text-center space-y-1">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs sm:text-[13px] font-semibold text-primary">
            <span>Copyright &copy; 2026 {branding.appName}. All Rights Reserved</span>
          </div>
          <p className="text-[11px] text-muted leading-relaxed">
            Disclaimer: This site {branding.appName} does not store any files on its server. All
            contents are provided by non-affiliated third parties.
          </p>
        </div>
      </div>
    </footer>
  );
}


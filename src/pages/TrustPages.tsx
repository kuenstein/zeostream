import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, FileText, Scale, Info, ArrowRight } from 'lucide-react';
import { Header } from '../components/Header';
import { SupportFooter } from '../components/SupportFooter';
import { useBranding } from '../context/BrandingContext';
import { applyRouteSeoMeta, PRIMARY_SITE_ORIGIN, resolveSiteOrigin } from '../utils/seo';

function TrustShell({
  icon,
  eyebrow,
  title,
  subtitle,
  canonicalPath,
  children,
}: {
  icon: React.ReactNode;
  eyebrow: string;
  title: string;
  subtitle: string;
  canonicalPath: string;
  children: React.ReactNode;
}) {
  const { branding } = useBranding();

  useEffect(() => {
    const origin = resolveSiteOrigin() || PRIMARY_SITE_ORIGIN;
    applyRouteSeoMeta({
      title: `${title} — ${branding.appName}`,
      description: subtitle,
      canonicalPath,
      ogType: 'website',
      siteName: branding.appName,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: `${title} — ${branding.appName}`,
        description: subtitle,
        url: `${origin}${canonicalPath}`,
        isPartOf: {
          '@type': 'WebSite',
          name: branding.appName,
          url: `${origin}/`,
        },
      },
    });
  }, [branding.appName, canonicalPath, subtitle, title]);

  return (
    <div className="min-h-dvh flex flex-col bg-canvas text-primary">
      <Header />
      <main className="flex-1 max-w-4xl w-full mx-auto px-3 sm:px-6 md:px-8 py-6 sm:py-10 space-y-6">
        <div className="rounded-2xl bg-surface border border-subtle p-5 sm:p-8 space-y-3">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-accent">
            {icon}
            <span>{eyebrow}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-primary">{title}</h1>
          <p className="text-sm text-secondary leading-relaxed">{subtitle}</p>
        </div>

        <article className="rounded-2xl bg-surface border border-subtle p-5 sm:p-8 space-y-6 text-sm text-secondary leading-relaxed">
          {children}
        </article>

        <nav
          aria-label="Legal & platform links"
          className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3"
        >
          <Link
            to="/about"
            className="rounded-xl bg-surface border border-subtle hover:border-accent/60 px-3.5 py-2.5 text-xs font-semibold text-primary flex items-center justify-between"
          >
            <span>About</span>
            <ArrowRight className="w-3.5 h-3.5 text-accent" />
          </Link>
          <Link
            to="/privacy"
            className="rounded-xl bg-surface border border-subtle hover:border-accent/60 px-3.5 py-2.5 text-xs font-semibold text-primary flex items-center justify-between"
          >
            <span>Privacy Policy</span>
            <ArrowRight className="w-3.5 h-3.5 text-accent" />
          </Link>
          <Link
            to="/terms"
            className="rounded-xl bg-surface border border-subtle hover:border-accent/60 px-3.5 py-2.5 text-xs font-semibold text-primary flex items-center justify-between"
          >
            <span>Terms of Service</span>
            <ArrowRight className="w-3.5 h-3.5 text-accent" />
          </Link>
          <Link
            to="/dmca"
            className="rounded-xl bg-surface border border-subtle hover:border-accent/60 px-3.5 py-2.5 text-xs font-semibold text-primary flex items-center justify-between"
          >
            <span>DMCA Policy</span>
            <ArrowRight className="w-3.5 h-3.5 text-accent" />
          </Link>
        </nav>
      </main>
      <SupportFooter />
    </div>
  );
}

export function AboutPage() {
  const { branding } = useBranding();

  return (
    <TrustShell
      icon={<Info className="w-4 h-4" />}
      eyebrow={`About ${branding.appName}`}
      title={`About ${branding.appName} (zeoz.me)`}
      subtitle={`Learn how ${branding.appName} organizes movies, TV series, anime, and AI dramas into a unified discovery and tracking hub at zeoz.me.`}
      canonicalPath="/about"
    >
      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">Official Brand & Platform</h2>
        <p>
          <strong>{branding.appName}</strong> (accessible at{' '}
          <a href="https://zeoz.me" className="text-accent hover:underline">
            zeoz.me
          </a>
          ) is an entertainment discovery, episode-tracking, and community platform built for viewers
          who follow movies, TV series, anime, and vertical AI dramas in one clean interface.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">Core Features</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Multi-catalog discovery:</strong> Browse trending 2026 films, international TV
            series (including Korean, Thai, and Chinese catalogs), seasonal anime, and vertical AI dramas.
          </li>
          <li>
            <strong>Watch history &amp; custom playlists:</strong> Sync where you left off across
            devices, maintain personal watchlists, and organize themed playlists.
          </li>
          <li>
            <strong>Community discussions:</strong> Share recommendations, spoiler-tagged episode
            reviews, and title links with fellow viewers.
          </li>
          <li>
            <strong>Multi-server playback routing:</strong> Switch effortlessly across supported external
            embed providers when viewing titles.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">Non-Hosting Notice</h2>
        <p>
          {branding.appName} operates solely as a metadata indexer and media discovery interface. No
          video files, copyrighted media streams, or downloadable episodes are hosted or stored on{' '}
          {branding.appName} servers. All external streams and trailers are provided by independent,
          non-affiliated third-party sources.
        </p>
      </section>

      <div className="pt-2 flex flex-wrap gap-3">
        <Link
          to="/collections"
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-accent text-accent-contrast text-xs font-semibold"
        >
          Browse Curated Collections
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-xl bg-elevated border border-strong text-xs font-semibold text-primary"
        >
          Explore Catalog
        </Link>
      </div>
    </TrustShell>
  );
}

export function PrivacyPolicyPage() {
  const { branding } = useBranding();

  return (
    <TrustShell
      icon={<ShieldCheck className="w-4 h-4" />}
      eyebrow="Privacy & Data Protection"
      title="Privacy Policy"
      subtitle={`How ${branding.appName} handles account data, browser storage, watch history, and community profiles.`}
      canonicalPath="/privacy"
    >
      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">1. Information We Collect</h2>
        <p>
          You can browse {branding.appName} catalogs without creating an account. If you choose to
          sign in via Google Authentication, we store your display name, email address, and optional
          avatar solely to maintain your profile, saved watchlists, custom playlists, watch history,
          and community posts.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">2. Local Browser Storage</h2>
        <p>
          We use local browser storage (`localStorage`) to remember visual theme settings, recent
          episode progress, cached catalog metadata for faster loading, and friendly watch-link slugs.
          You may clear this storage at any time through your browser settings.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">3. Third-Party Services</h2>
        <p>
          Public metadata (posters, titles, synopses, and episode listings) and embedded video players
          are fetched from third-party APIs and embed providers. Interacting with an embedded player may
          be subject to the privacy and cookie policies of the respective third-party video host.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">4. Account &amp; Data Deletion</h2>
        <p>
          Registered users can update their public profile details, clear watch history, or request
          account deletion directly from Account settings or by emailing{' '}
          <a href="mailto:support@zeoz.me" className="text-accent hover:underline">
            support@zeoz.me
          </a>
          .
        </p>
      </section>
    </TrustShell>
  );
}

export function TermsOfServicePage() {
  const { branding } = useBranding();

  return (
    <TrustShell
      icon={<FileText className="w-4 h-4" />}
      eyebrow="Platform Rules"
      title="Terms of Service"
      subtitle={`Guidelines for using ${branding.appName}, community discussions, and external discovery links.`}
      canonicalPath="/terms"
    >
      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">1. Acceptance of Terms</h2>
        <p>
          By accessing or using {branding.appName} (zeoz.me), you agree to abide by these Terms of
          Service and all applicable local, national, and international laws.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">2. Index &amp; Discovery Role</h2>
        <p>
          {branding.appName} provides search, catalog metadata, watch-progress tracking, and external
          player embeds sourced from publicly accessible third-party services. We do not control,
          endorse, or guarantee the uptime or availability of external third-party streams.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">3. Community Conduct</h2>
        <p>
          When posting in community discussions or sending direct messages, users must avoid spam,
          harassment, hate speech, malicious links, or deceptive impersonation. Unmarked plot spoilers
          should use the spoiler toggle. Moderators may remove violating content or suspend abusive
          accounts.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">4. Service Availability</h2>
        <p>
          Features, catalog availability, and external providers may change over time without prior
          notice. If you have questions about these terms, reach out to{' '}
          <a href="mailto:support@zeoz.me" className="text-accent hover:underline">
            support@zeoz.me
          </a>
          .
        </p>
      </section>
    </TrustShell>
  );
}

export function DmcaPage() {
  const { branding } = useBranding();

  return (
    <TrustShell
      icon={<Scale className="w-4 h-4" />}
      eyebrow="Intellectual Property"
      title="DMCA & Copyright Policy"
      subtitle={`Copyright notice and takedown instructions for ${branding.appName} (zeoz.me).`}
      canonicalPath="/dmca"
    >
      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">Non-Hosting Statement</h2>
        <p>
          {branding.appName} does not host, upload, store, or distribute any video or media files on its
          own servers. All media listings reference public metadata indexes and non-affiliated
          third-party embed providers.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">Submitting a Removal Notice</h2>
        <p>
          {branding.appName} respects intellectual property rights and promptly responds to valid
          copyright notices under the Digital Millennium Copyright Act (DMCA). To request removal of
          an indexed link or listing on zeoz.me, please send a written notice containing:
        </p>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Identification of the copyrighted work claimed to have been infringed.</li>
          <li>Exact URL(s) on zeoz.me referencing the material to be removed or disabled.</li>
          <li>Your full name, organization (if applicable), email address, and phone number.</li>
          <li>
            A good-faith statement that the disputed use is not authorized by the copyright owner, its
            agent, or the law.
          </li>
          <li>
            A statement under penalty of perjury that the notice is accurate and you are authorized to
            act on behalf of the copyright owner, along with your electronic or physical signature.
          </li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-lg font-bold text-primary">Designated Contact</h2>
        <p>
          Send DMCA notices to{' '}
          <a href="mailto:legal@zeoz.me" className="text-accent hover:underline">
            legal@zeoz.me
          </a>{' '}
          with the subject line <strong>&ldquo;DMCA Takedown Notice — {branding.appName}&rdquo;</strong>.
          Valid requests are reviewed promptly, and matching catalog links are de-indexed accordingly.
        </p>
      </section>
    </TrustShell>
  );
}

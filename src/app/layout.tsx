import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { Analytics } from '@vercel/analytics/next';
import { JsonLd } from '@/components/JsonLd';
import { PostHogAnalytics } from '@/components/PostHogAnalytics';
import { organizationLd, websiteLd } from '@/lib/seo';
import { BING_SITE_VERIFICATION, GOOGLE_SITE_VERIFICATION, SITE_NAME, SITE_URL, TITLE_SUFFIX } from '@/config/seo';

// Downloaded at build time and served from our own domain: no render-blocking request to Google.
const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-inter',
});

const DEFAULT_TITLE = 'Tech Scorecard: tech reviews combined into one critic score';
const DEFAULT_DESCRIPTION =
  'Professional reviews of new phones, laptops, headphones, watches and more, combined into one weighted 0-100 critic score. Every review links to the original.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: DEFAULT_TITLE, template: `%s${TITLE_SUFFIX}` },
  description: DEFAULT_DESCRIPTION,
  openGraph: {
    siteName: SITE_NAME,
    type: 'website',
    locale: 'en_US',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
  twitter: { card: 'summary_large_image' },
  verification: {
    ...(GOOGLE_SITE_VERIFICATION ? { google: GOOGLE_SITE_VERIFICATION } : {}),
    ...(BING_SITE_VERIFICATION ? { other: { 'msvalidate.01': BING_SITE_VERIFICATION } } : {}),
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen font-sans">
        <JsonLd data={[websiteLd, organizationLd]} />
        {/* Keyboard and screen-reader users jump past the header. Hidden until focused.
            Ported from Broadway Scorecard (BRO-8463): <main> needs tabIndex={-1} so focus
            really moves there, and scroll-mt-16 so the sticky 64px header does not cover it. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-lg focus:bg-ink focus:px-4 focus:text-white"
        >
          Skip to main content
        </a>
        <Header />
        <main id="main-content" tabIndex={-1} className="scroll-mt-16 focus:outline-none">
          {children}
        </main>
        <Footer />
        <Analytics />
        <PostHogAnalytics />
      </body>
    </html>
  );
}

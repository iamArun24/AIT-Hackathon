import type { Metadata, Viewport } from 'next';
import { Fraunces, Inter } from 'next/font/google';
import { StoryGate, storyBootScript } from '@/components/story/story-gate';
import './globals.css';
import './remaster.css';
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const fraunces = Fraunces({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  style: ['normal', 'italic'],
  axes: ['SOFT', 'opsz'],
});
export const metadata: Metadata = {
  title: 'CampusFlow · Your campus, connected',
  description:
    'One campus. Every permission. Completely connected. Secure leave, academic outpasses and verified campus movement.',
  applicationName: 'CampusFlow',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon.svg' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#b9a3ec' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: storyBootScript }} />
      </head>
      <body>
        {children}
        <StoryGate />
      </body>
    </html>
  );
}

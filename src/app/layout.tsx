import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'BhashaSetu - भाषासेतु | Hindi • Turkish • English Voice Translator',
  description:
    'Real-time two-way AI voice translation and calling web app for Hindi, Turkish, and English.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'BhashaSetu',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/icon.svg',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: '#090d16',
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="hi" className="h-full antialiased">
      <body className="min-h-full bg-slate-950 text-slate-100 selection:bg-orange-500/30">
        {children}
      </body>
    </html>
  );
}

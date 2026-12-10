import { Montserrat } from 'next/font/google';
import './globals.css';

const montserrat = Montserrat({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--font-montserrat',
  display: 'swap',
});

export const metadata = {
  title: { template: '%s · PawFeeder', default: 'PawFeeder' },
  description: 'Monitoring nafsu makan & penjadwalan automatic pet feeder',
};

export const viewport = { width: 'device-width', initialScale: 1 };

// Pasang tema tersimpan sebelum halaman tampil supaya tidak berkedip
const themeScript = `try{var t=localStorage.getItem('petfeeder.theme');if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t);document.documentElement.classList.toggle('dark',t==='dark')}else if(window.matchMedia('(prefers-color-scheme: dark)').matches){document.documentElement.classList.add('dark')}}catch(e){}`;

export default function RootLayout({ children }) {
  return (
    <html lang="id" className={montserrat.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

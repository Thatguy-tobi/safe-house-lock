import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Safe House Door',
  description: 'Sign-language safe-word lock running an ONNX model in the browser',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

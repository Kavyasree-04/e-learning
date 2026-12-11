import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "E-Learning Platform | E-Learning Platform",
  description: "A guided, game-like data analysis learning journey with daily practice and mentor support.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}

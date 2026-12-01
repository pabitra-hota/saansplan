import "./globals.css";
import "./dashboard.css";
import "maplibre-gl/dist/maplibre-gl.css";
import { SaansPlanProvider } from "../context/saansplan-context";
import { AppShell } from "../components/shell/app-shell";

export const metadata = {
  title: "SaansPlan | Know your air. Plan your day.",
  description:
    "Next-day PM2.5 and weather intelligence for Delhi NCR. Predict. Verify. Explain. Protect.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <SaansPlanProvider>
          <AppShell>{children}</AppShell>
        </SaansPlanProvider>
      </body>
    </html>
  );
}

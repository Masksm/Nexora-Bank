import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.nexorabank.app",
  appName: "Nexora Bank",
  webDir: "out",
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: "#07110f",
      showSpinner: false,
    },
  },
  server: {
    // Nexora uses Next.js server features (Auth cookies, middleware and server actions),
    // so the Android shell loads the deployed HTTPS application rather than exporting
    // an incomplete static copy of the banking experience.
    url: "https://nexora-bank-git-main-masksms-projects.vercel.app",
    cleartext: false,
    allowNavigation: ["nexora-bank-git-main-masksms-projects.vercel.app"],
  },
};

export default config;

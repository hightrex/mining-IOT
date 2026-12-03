import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./sections/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Industrial/OT-panel inspired palette rather than default Tailwind blues.
        panel: {
          bg: "#0f1417",
          surface: "#171d21",
          border: "#2a3339",
        },
        status: {
          ok: "#3ecf8e",
          warn: "#f5a623",
          alarm: "#e5484d",
        },
      },
      fontFamily: {
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;

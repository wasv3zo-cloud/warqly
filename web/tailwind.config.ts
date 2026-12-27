import type { Config } from "tailwindcss";

export default {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        paper: "#F3F5F2",
        sheet: "#FFFFFF",
        ink: { DEFAULT: "#16231F", soft: "#2D3B36" },
        muted: "#52635D",
        rule: "#D9E0DC",
        accent: { DEFAULT: "#0F6B55", dark: "#0B5141" },
        marker: { DEFAULT: "#F2C14E", wash: "#FBEBC2" },
        danger: "#B42318",
      },
      fontFamily: {
        sans: ['"IBM Plex Sans Arabic"', "system-ui", "Tahoma", "sans-serif"],
        display: ['"Reem Kufi"', '"IBM Plex Sans Arabic"', "sans-serif"],
      },
      fontSize: {
        hero: ["clamp(2.6rem, 5vw, 4.1rem)", { lineHeight: "1.15", letterSpacing: "-0.01em" }],
      },
      keyframes: { slide: { from: { transform: "translateX(-100%)" }, to: { transform: "translateX(250%)" } } },
      animation: { slide: "slide 1.4s ease-in-out infinite" },
      boxShadow: {
        sheet: "0 0 0 1px #E2E8E4, 0 1px 2px rgba(22,35,31,.05), 0 6px 16px -6px rgba(22,35,31,.1)",
        lift: "0 0 0 1px #E2E8E4, 0 2px 0 rgba(22,35,31,.05), 0 18px 32px -16px rgba(22,35,31,.28)",
      },
    },
  },
  plugins: [],
} satisfies Config;

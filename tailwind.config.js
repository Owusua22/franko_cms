/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        /* ------------------------------------------------------------------
           Franko Trading official brand palette.
           Green #006838 and Red #BF1E30 were extracted directly from the
           official Franko logo (assets/frankoIcon.png). Shades below are
           derived tints/shades of those two hues for UI states — no
           unrelated brand colours are introduced.
        ------------------------------------------------------------------ */
        franko: {
          green: {
            DEFAULT: "#006838",
            dark: "#004d2a",
            darker: "#00381f",
            light: "#e6f2ec",
            lighter: "#f2f8f5",
            muted: "#cce5d8",
          },
          red: {
            DEFAULT: "#BF1E30",
            dark: "#9c1827",
            light: "#fbe9eb",
            lighter: "#fdf4f5",
            muted: "#f2c6cb",
          },
        },
      },
      boxShadow: {
        card: "0 1px 2px 0 rgba(16, 24, 40, 0.05)",
        "card-hover": "0 4px 12px 0 rgba(16, 24, 40, 0.08)",
      },
      keyframes: {
        "fade-in": {
          from: { opacity: "0", transform: "translateY(4px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-in": "fade-in 0.25s ease-out both",
      },
    },
  },
  plugins: [],
}

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        forest: "#173D32",
        gold: "#D6AD55",
        "gold-light": "#E8C77A",
        cranberry: "#B8324A",
        cream: "#FFF8E9",
        ink: "#24352D",
        "ink-muted": "#43564A"
      }
    }
  },
  plugins: []
};

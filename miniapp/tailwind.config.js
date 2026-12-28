/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        midnight: "#101827",
        snow: "#F7F8FA",
        cranberry: "#B8324A",
        pine: "#1E6B55"
      }
    }
  },
  plugins: []
};

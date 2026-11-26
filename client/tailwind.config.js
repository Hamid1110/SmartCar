/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      colors: {
        navy: { 950: '#0b1422', 900: '#0f1a2b', 800: '#16233a', 700: '#1e2d47', 600: '#2a3a57' },
        brand: Object.fromEntries([50, 100, 500, 600, 700].map((k) => [k, `rgb(var(--brand-${k}) / <alpha-value>)`])),
        tint: { green: '#dfe8e3', sand: '#ebe7df', blue: '#dde3ec', rose: '#e9e1e4' },
      },
      boxShadow: { card: '0 1px 2px rgba(15,23,42,.04), 0 1px 3px rgba(15,23,42,.06)' },
    },
  },
  plugins: [],
};

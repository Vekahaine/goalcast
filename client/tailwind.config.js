/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        pitch: { DEFAULT: '#0B0F19', 800: '#111827', 700: '#161E2E', 600: '#1E293B' },
        neon: { DEFAULT: '#00E676', dark: '#00B85C' },
        gold: { DEFAULT: '#FFD700', dark: '#C9A800' },
        live: '#FF1744'
      },
      fontFamily: {
        display: ['"Barlow Condensed"', '"Arial Narrow"', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        neon: '0 0 24px rgba(0,230,118,0.35)',
        gold: '0 0 24px rgba(255,215,0,0.35)'
      }
    }
  },
  plugins: []
}

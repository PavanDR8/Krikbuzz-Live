/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: { extend: { colors: { navy: { 950: '#070d1a', 900: '#0b1220', 800: '#111b30', 700: '#1a2742' }, live: '#22c55e', ai: '#8b7cf6' } } },
  plugins: [],
};

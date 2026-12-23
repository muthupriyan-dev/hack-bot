/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#080B12',
        panel: '#101622',
        neon: '#00E5A8',
        cyan: '#00B8FF',
        muted: '#8994A5',
      },
    },
  },
  plugins: [],
};

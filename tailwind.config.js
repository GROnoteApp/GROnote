/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './index.html',
    './app.js',
    './**/*.html',
    './**/*.js',
    '!./node_modules/**',
    '!./dist/**',
    '!./.git/**'
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0fdf4',
          100: '#dcfce7',
          500: '#22c55e',
          600: '#16a34a',
          700: '#15803d',
          800: '#166534',
          900: '#14532d'
        }
      }
    }
  },
  // These are utility classes that are also toggled by application logic.
  safelist: [
    'hidden',
    'block',
    'flex',
    'inline-flex',
    'grid',
    'is-hidden'
  ]
};

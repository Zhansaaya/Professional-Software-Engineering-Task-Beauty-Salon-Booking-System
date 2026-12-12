/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: 'rgb(var(--c-ivory) / <alpha-value>)',
        cream: 'rgb(var(--c-cream) / <alpha-value>)',
        sand: 'rgb(var(--c-sand) / <alpha-value>)',
        stone: 'rgb(var(--c-stone) / <alpha-value>)',
        taupe: 'rgb(var(--c-taupe) / <alpha-value>)',
        charcoal: 'rgb(var(--c-charcoal) / <alpha-value>)',
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        gold: 'rgb(var(--c-gold) / <alpha-value>)',
        'gold-deep': 'rgb(var(--c-gold-deep) / <alpha-value>)',
        'gold-soft': 'rgb(var(--c-gold-soft) / <alpha-value>)',
        danger: 'rgb(var(--c-danger) / <alpha-value>)',
        success: 'rgb(var(--c-success) / <alpha-value>)',
      },
      fontFamily: {
        display: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Manrope', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgb(42 39 36 / 0.04), 0 8px 24px -12px rgb(42 39 36 / 0.12)',
        lift: '0 2px 4px rgb(42 39 36 / 0.05), 0 18px 40px -20px rgb(42 39 36 / 0.25)',
      },
      borderRadius: { xl: '0.875rem', '2xl': '1.25rem' },
      letterSpacing: { eyebrow: '0.22em' },
      maxWidth: { content: '72rem' },
    },
  },
  plugins: [],
};

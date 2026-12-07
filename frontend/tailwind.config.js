/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Source Sans 3"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        canvas: 'rgb(var(--sx-canvas) / <alpha-value>)',
        subtle: 'rgb(var(--sx-subtle) / <alpha-value>)',
        surface: 'rgb(var(--sx-surface) / <alpha-value>)',
        hairline: 'rgb(var(--sx-hairline) / <alpha-value>)',
        'border-strong': 'rgb(var(--sx-border-strong) / <alpha-value>)',
        ink: {
          DEFAULT: 'rgb(var(--sx-ink) / <alpha-value>)',
          muted: 'rgb(var(--sx-ink-muted) / <alpha-value>)',
          faint: 'rgb(var(--sx-ink-faint) / <alpha-value>)',
        },
        brand: {
          DEFAULT: 'rgb(var(--sx-brand) / <alpha-value>)',
          hover: 'rgb(var(--sx-brand-hover) / <alpha-value>)',
          ink: 'rgb(var(--sx-brand-ink) / <alpha-value>)',
          tint: 'rgb(var(--sx-brand-tint) / <alpha-value>)',
          border: 'rgb(var(--sx-brand-border) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};

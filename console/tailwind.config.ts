import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', 'ui-sans-serif', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        bg: {
          DEFAULT: 'var(--hsc-bg)',
          surface: 'var(--hsc-surface)',
          subtle: 'var(--hsc-surface-subtle)',
          elevated: 'var(--hsc-surface-elevated)',
          hover: 'var(--hsc-surface-hover)',
          active: 'var(--hsc-surface-active)',
        },
        fg: {
          DEFAULT: 'var(--hsc-fg)',
          secondary: 'var(--hsc-fg-secondary)',
          muted: 'var(--hsc-fg-muted)',
          inverse: 'var(--hsc-fg-inverse)',
        },
        border: {
          DEFAULT: 'var(--hsc-border)',
          strong: 'var(--hsc-border-strong)',
          subtle: 'var(--hsc-border-subtle)',
        },
        accent: {
          DEFAULT: 'var(--hsc-accent)',
          hover: 'var(--hsc-accent-hover)',
          subtle: 'var(--hsc-accent-subtle)',
          fg: 'var(--hsc-accent-fg)',
        },
        status: {
          success: 'var(--hsc-success)',
          'success-bg': 'var(--hsc-success-bg)',
          'success-border': 'var(--hsc-success-border)',
          warning: 'var(--hsc-warning)',
          'warning-bg': 'var(--hsc-warning-bg)',
          'warning-border': 'var(--hsc-warning-border)',
          error: 'var(--hsc-error)',
          'error-bg': 'var(--hsc-error-bg)',
          'error-border': 'var(--hsc-error-border)',
        },
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
    },
  },
  plugins: [],
} satisfies Config;

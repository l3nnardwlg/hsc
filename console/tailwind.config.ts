import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"IBM Plex Sans"',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          '"Segoe UI"',
          'sans-serif',
        ],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        bg: {
          DEFAULT: 'var(--hsc-bg)',
          surface: 'var(--hsc-surface)',
          subtle: 'var(--hsc-surface-subtle)',
          elevated: 'var(--hsc-surface-elevated)',
          hover: 'var(--hsc-surface-hover)',
          active: 'var(--hsc-surface-active)',
          backdrop: 'var(--hsc-backdrop)',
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
          border: 'var(--hsc-accent-border)',
          fg: 'var(--hsc-accent-fg)',
          solid: 'var(--hsc-accent-solid)',
          'solid-hover': 'var(--hsc-accent-solid-hover)',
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
      // Type scale: nothing below 12px. xs is the dense-UI body size (13px).
      fontSize: {
        '2xs': ['0.75rem', { lineHeight: '1rem' }],
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
      },
      // Radius tokens: controls (rounded) vs. surfaces (rounded-md / rounded-lg).
      borderRadius: {
        DEFAULT: '0.375rem',
        md: '0.5rem',
        lg: '0.5rem',
      },
      boxShadow: {
        sm: 'var(--hsc-shadow-sm)',
        lg: 'var(--hsc-shadow-lg)',
        xl: 'var(--hsc-shadow-lg)',
      },
      spacing: {
        sidebar: 'var(--hsc-sidebar-width)',
        topbar: 'var(--hsc-topbar-height)',
      },
      maxWidth: {
        page: '1280px',
      },
    },
  },
  plugins: [],
} satisfies Config;

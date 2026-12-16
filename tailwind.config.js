/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'bg-base': 'rgb(var(--color-bg-base) / <alpha-value>)',
        'bg-panel': 'rgb(var(--color-bg-panel) / <alpha-value>)',
        'bg-input': 'rgb(var(--color-bg-input) / <alpha-value>)',
        'text-main': 'rgb(var(--color-text-main) / <alpha-value>)',
        'text-muted': 'rgb(var(--color-text-muted) / <alpha-value>)',
        primary: 'rgb(var(--color-primary) / <alpha-value>)',
        secondary: 'rgb(var(--color-secondary) / <alpha-value>)',
        tertiary: 'rgb(var(--color-tertiary) / <alpha-value>)',
        'border-line': 'rgb(var(--color-border) / <alpha-value>)',
      },
      borderRadius: {
        panel: 'var(--radius-panel)',
        btn: 'var(--radius-btn)',
        'ui-xs': 'var(--ui-radius-xs)',
        'ui-sm': 'var(--ui-radius-sm)',
        'ui-md': 'var(--ui-radius-md)',
        'ui-lg': 'var(--ui-radius-lg)',
        'ui-xl': 'var(--ui-radius-xl)',
        'ui-pill': 'var(--ui-radius-pill)',
      },
      borderWidth: {
        line: 'var(--border-thick)',
      },
      boxShadow: {
        btn: 'var(--shadow-btn)',
        panel: 'var(--shadow-panel)',
        'ui-focus': 'var(--ui-focus-ring)',
      },
      fontFamily: {
        sans: 'var(--font-base)',
        ui: 'var(--ui-font-family)',
      },
      fontSize: {
        'ui-micro': ['var(--ui-text-micro)', { lineHeight: 'var(--ui-line-tight)', letterSpacing: 'var(--ui-letter-normal)' }],
        'ui-caption': ['var(--ui-text-caption)', { lineHeight: 'var(--ui-line-normal)', letterSpacing: 'var(--ui-letter-normal)' }],
        'ui-label': ['var(--ui-text-label)', { lineHeight: 'var(--ui-line-tight)', letterSpacing: 'var(--ui-letter-label)' }],
        'ui-body': ['var(--ui-text-body)', { lineHeight: 'var(--ui-line-normal)', letterSpacing: 'var(--ui-letter-normal)' }],
        'ui-body-lg': ['var(--ui-text-body-lg)', { lineHeight: 'var(--ui-line-relaxed)', letterSpacing: 'var(--ui-letter-normal)' }],
        'ui-title-sm': ['var(--ui-text-title-sm)', { lineHeight: 'var(--ui-line-tight)', letterSpacing: 'var(--ui-letter-normal)' }],
        'ui-title-md': ['var(--ui-text-title-md)', { lineHeight: 'var(--ui-line-tight)', letterSpacing: 'var(--ui-letter-normal)' }],
        'ui-title-lg': ['var(--ui-text-title-lg)', { lineHeight: 'var(--ui-line-tight)', letterSpacing: 'var(--ui-letter-normal)' }],
      },
      height: {
        'ui-control-sm': 'var(--ui-control-height-sm)',
        'ui-control-md': 'var(--ui-control-height-md)',
        'ui-control-lg': 'var(--ui-control-height-lg)',
      },
      minHeight: {
        'ui-hit': 'var(--ui-hit-target-min)',
        'ui-control-sm': 'var(--ui-control-height-sm)',
        'ui-control-md': 'var(--ui-control-height-md)',
        'ui-control-lg': 'var(--ui-control-height-lg)',
      },
      spacing: {
        'ui-1': 'var(--ui-space-1)',
        'ui-2': 'var(--ui-space-2)',
        'ui-3': 'var(--ui-space-3)',
        'ui-4': 'var(--ui-space-4)',
        'ui-5': 'var(--ui-space-5)',
        'ui-6': 'var(--ui-space-6)',
      },
      keyframes: {
        pop: {
          '0%': { opacity: '0', transform: 'scale(0.96) translateY(8px)' },
          '100%': { opacity: '1', transform: 'scale(1) translateY(0)' },
        },
      },
    },
  },
};

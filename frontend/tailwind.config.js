/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // Modern Nature Travel Design Tokens
        forest: {
          900: '#14532D',
          800: '#166534',
          700: '#166534',
          600: '#15803D',
          500: '#22C55E',
          100: '#DCFCE7',
          50: '#F0FDF4',
        },
        mint: {
          50: '#ECFDF5',
          100: '#D1FAE5',
          200: '#A7F3D0',
          500: '#10B981',
        },
        neutral: {
          app: '#F7FAF7',
          surface: '#FFFFFF',
          main: '#17201A',
          muted: '#66736A',
          border: '#E2E8E3',
        },
        earth: {
          beige: '#E8E1D4',
          sand: '#F5F1E8',
          stone: '#8A7F6B',
        },
        semantic: {
          success: '#22C55E',
          warning: '#F5A524',
          error: '#EF4444',
          info: '#3B82F6',
        },
        dark: {
          bg: '#0D1711',
          surface: '#142019',
          primary: '#34D399',
          text: '#F0FDF4',
          muted: '#8B9D91',
          border: '#1F2E24',
        },
        gold: {
          50: '#FDFBF7',
          100: '#FBF6EC',
          200: '#F5E8C7',
          300: '#EBDDC1',
          400: '#E3CF9B',
          500: '#CFBE9A',
          600: '#B8A478',
        },
        // Backward-compatible alias for existing views
        touros: {
          green: '#166534',
          greenLight: '#DCFCE7',
          greenMid: '#15803D',
          amber: '#F5A524',
          amberLight: '#FEF3C7',
          blue: '#3B82F6',
          blueLight: '#E0F2FE',
          red: '#EF4444',
          redLight: '#FEE2E2',
          bg: '#F7FAF7',
          card: '#FFFFFF',
          text: '#17201A',
          subtext: '#66736A',
          border: '#E2E8E3',
        }
      },
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'Arial', 'sans-serif'],
        serif: ['"Be Vietnam Pro"', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'Arial', 'sans-serif'],
      },
      borderRadius: {
        'sm': '8px',
        'md': '12px',
        'lg': '16px',
        'xl': '20px',
        'full': '999px',
      },
      boxShadow: {
        'xs': '0 1px 2px rgba(20, 32, 25, 0.04)',
        'sm': '0 2px 8px rgba(20, 32, 25, 0.06)',
        'md': '0 8px 24px rgba(20, 32, 25, 0.08)',
        'lg': '0 16px 40px rgba(20, 32, 25, 0.12)',
      },
      transitionTimingFunction: {
        'nature': 'cubic-bezier(0.16, 1, 0.3, 1)',
      }
    },
  },
  plugins: [],
}

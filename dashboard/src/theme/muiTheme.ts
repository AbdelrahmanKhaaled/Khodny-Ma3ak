import { createTheme, alpha, type Theme } from '@mui/material/styles';
import { fontFamily, palette, radius, shadows, type ThemeMode } from './tokens';

export function createAppTheme(mode: ThemeMode): Theme {
  const p = palette[mode];
  return createTheme({
    direction: 'rtl',
    palette: {
      mode,
      primary: { main: p.action, dark: p.actionHover, contrastText: p.onAction },
      secondary: { main: p.brand, contrastText: mode === 'light' ? '#fff' : p.brandDeep },
      success: { main: p.success, contrastText: '#fff' },
      warning: { main: p.warning, contrastText: '#fff' },
      error: { main: p.error, contrastText: '#fff' },
      info: { main: p.sky },
      background: { default: p.canvas, paper: p.card },
      text: { primary: p.text, secondary: p.textSecondaryStrong },
      divider: p.border,
    },
    shape: { borderRadius: radius.md },
    typography: {
      fontFamily,
      fontSize: 14,
      h1: { fontSize: 28, fontWeight: 800, lineHeight: 1.25 },
      h2: { fontSize: 24, fontWeight: 800, lineHeight: 1.2 },
      h3: { fontSize: 20, fontWeight: 700, lineHeight: 1.25 },
      h4: { fontSize: 18, fontWeight: 700, lineHeight: 1.3 },
      h5: { fontSize: 16, fontWeight: 700, lineHeight: 1.3 },
      h6: { fontSize: 14, fontWeight: 700, lineHeight: 1.3 },
      body1: { fontSize: 14, lineHeight: 1.6 },
      body2: { fontSize: 13, lineHeight: 1.55 },
      caption: { fontSize: 12, lineHeight: 1.5 },
      button: { fontSize: 14, fontWeight: 700, textTransform: 'none', letterSpacing: 0 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: { body: { backgroundColor: p.canvas, color: p.text } },
      },
      MuiButtonBase: { defaultProps: { disableRipple: false } },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: radius.md,
            paddingInline: 16,
            minHeight: 40,
            gap: 6,
            transition: 'background-color .18s, border-color .18s, color .18s, transform .12s',
            '&:active': { transform: 'scale(0.98)' },
          },
          sizeSmall: { minHeight: 32, paddingInline: 12, fontSize: 13, borderRadius: radius.sm },
          sizeLarge: { minHeight: 48, fontSize: 15 },
          outlined: { borderColor: p.borderStrong, color: p.text, '&:hover': { borderColor: p.action, backgroundColor: p.highlight } },
          text: { '&:hover': { backgroundColor: p.highlight } },
          startIcon: { marginInlineStart: 0, marginInlineEnd: 0 },
          endIcon: { marginInlineStart: 0, marginInlineEnd: 0 },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: { borderRadius: radius.md, color: p.textSecondaryStrong, '&:hover': { backgroundColor: p.highlight, color: p.text } },
        },
      },
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: { root: { backgroundImage: 'none' }, outlined: { borderColor: p.border } },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: radius.md,
            backgroundColor: p.card,
            '& .MuiOutlinedInput-notchedOutline': { borderColor: p.border },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: p.borderStrong },
            '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: p.action, borderWidth: 1.5 },
          },
          input: { '&::placeholder': { color: p.textSecondary, opacity: 1 } },
        },
      },
      MuiInputLabel: { styleOverrides: { root: { color: p.textSecondaryStrong } } },
      MuiFormHelperText: { styleOverrides: { root: { marginInline: 2 } } },
      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: radius.lg, border: `1px solid ${p.border}`, boxShadow: shadows.overlay },
        },
      },
      MuiBackdrop: { styleOverrides: { root: { backgroundColor: p.overlay } } },
      MuiDrawer: { styleOverrides: { paper: { borderColor: p.border, backgroundColor: p.card } } },
      MuiMenu: {
        styleOverrides: {
          paper: { borderRadius: radius.md, border: `1px solid ${p.border}`, boxShadow: shadows.raised, marginTop: 6 },
          list: { padding: 6 },
        },
      },
      MuiMenuItem: {
        styleOverrides: {
          root: { borderRadius: radius.sm, minHeight: 38, fontSize: 14, gap: 10, '&.Mui-selected': { backgroundColor: p.highlight } },
        },
      },
      MuiPopover: { styleOverrides: { paper: { borderRadius: radius.lg, border: `1px solid ${p.border}`, boxShadow: shadows.raised } } },
      MuiTooltip: {
        defaultProps: { arrow: true, enterDelay: 300 },
        styleOverrides: {
          tooltip: { backgroundColor: mode === 'light' ? p.brandDeep : '#1F3448', fontSize: 12, borderRadius: radius.sm, padding: '6px 10px' },
          arrow: { color: mode === 'light' ? p.brandDeep : '#1F3448' },
        },
      },
      MuiTabs: {
        styleOverrides: {
          root: { minHeight: 44 },
          indicator: { height: 3, borderRadius: 3, backgroundColor: p.action },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 44,
            fontWeight: 700,
            fontSize: 14,
            color: p.textSecondaryStrong,
            paddingInline: 14,
            '&.Mui-selected': { color: p.text },
          },
        },
      },
      MuiChip: {
        styleOverrides: { root: { borderRadius: radius.pill, fontWeight: 700, fontSize: 12 } },
      },
      MuiSwitch: {
        styleOverrides: {
          switchBase: { '&.Mui-checked + .MuiSwitch-track': { opacity: 1, backgroundColor: p.action } },
          track: { backgroundColor: p.borderStrong, opacity: 1 },
        },
      },
      MuiCheckbox: { styleOverrides: { root: { color: p.borderStrong } } },
      MuiPaginationItem: {
        styleOverrides: {
          root: {
            borderRadius: radius.sm,
            fontWeight: 700,
            '&.Mui-selected': { backgroundColor: p.action, color: p.onAction, '&:hover': { backgroundColor: p.actionHover } },
          },
        },
      },
      MuiLinearProgress: {
        styleOverrides: { root: { borderRadius: 99, backgroundColor: p.neutralBg, height: 6 }, bar: { borderRadius: 99 } },
      },
      MuiSkeleton: { styleOverrides: { root: { backgroundColor: alpha(p.textSecondary, 0.12) } } },
      MuiAlert: {
        styleOverrides: { root: { borderRadius: radius.md, alignItems: 'flex-start', fontSize: 13 } },
        variants: [
          { props: { variant: 'standard', severity: 'info' }, style: { backgroundColor: p.highlight, color: p.text } },
          { props: { variant: 'standard', severity: 'success' }, style: { backgroundColor: p.successBg, color: p.successText } },
          { props: { variant: 'standard', severity: 'warning' }, style: { backgroundColor: p.warningBg, color: p.warningText } },
          { props: { variant: 'standard', severity: 'error' }, style: { backgroundColor: p.errorBg, color: p.errorText } },
        ],
      },
      MuiToggleButton: {
        styleOverrides: {
          root: {
            border: 'none',
            borderRadius: `${radius.sm}px !important`,
            fontWeight: 700,
            fontSize: 13,
            paddingInline: 12,
            paddingBlock: 6,
            color: p.textSecondaryStrong,
            '&.Mui-selected': { backgroundColor: p.card, color: p.text, boxShadow: shadows.card, '&:hover': { backgroundColor: p.card } },
          },
        },
      },
      MuiToggleButtonGroup: {
        styleOverrides: { root: { backgroundColor: p.neutralBg, padding: 3, borderRadius: radius.md, gap: 2 } },
      },
    },
  });
}

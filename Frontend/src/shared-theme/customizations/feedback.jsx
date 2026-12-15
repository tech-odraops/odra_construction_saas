import { alpha } from '@mui/material/styles';
import { gray } from '../themePrimitives';

export const feedbackCustomizations = {
  MuiDialog: {
    styleOverrides: {
      root: ({ theme }) => ({
        '& .MuiDialog-paper': {
          borderRadius: '10px',
          border: '1px solid',
          borderColor: (theme.vars || theme).palette.divider,
        },
        // Phones and tablets: every popup is a bottom sheet.
        [theme.breakpoints.down('md')]: {
          '& .MuiDialog-container': {
            alignItems: 'flex-end',
          },
          '& .MuiDialog-paper:not(.MuiDialog-paperFullScreen)': {
            width: '100%',
            maxWidth: 'none',
            maxHeight: 'calc(100dvh - var(--dashboard-gap))',
            margin: 0,
            paddingBottom: 'env(safe-area-inset-bottom)',
            borderBottom: 0,
            borderRadius: 'var(--dashboard-container-radius) var(--dashboard-container-radius) 0 0',
          },
        },
      }),
    },
  },
  MuiDialogActions: {
    styleOverrides: {
      // Bottom-sheet footer buttons share the full width.
      root: ({ theme }) => ({
        [theme.breakpoints.down('md')]: {
          '& > *': { flex: '1 1 0' },
        },
      }),
    },
  },
  MuiLinearProgress: {
    styleOverrides: {
      root: ({ theme }) => ({
        height: 8,
        borderRadius: 8,
        backgroundColor: alpha(theme.palette.success.main, 0.1)
      }),
    },
  },
};

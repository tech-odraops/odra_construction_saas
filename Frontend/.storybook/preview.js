import { createElement } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import AppTheme from '../src/shared-theme/AppTheme';
// Same global styles as src/main.jsx, so CSS-variable tokens and base styles resolve in stories.
import '../src/index.css';
import '../src/App.css';
import '../src/shared-theme/variables.css';
import './preview.css';

const preview = {
  decorators: [
    (Story) => createElement(AppTheme, null, createElement(CssBaseline), createElement(Story)),
  ],
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;

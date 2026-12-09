import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import Button from '../../atoms/Button/Button';
import BottomActionBar from './BottomActionBar';

const DEFAULT_ROUTE = '/founder/project/demo';

// Single router for every story; set `parameters.route` to change the path.
// The key remounts the router when switching between stories with different routes.
const withRoute = (Story, { parameters }) => {
  const route = parameters.route ?? DEFAULT_ROUTE;
  return createElement(
    MemoryRouter,
    { key: route, initialEntries: [route] },
    createElement(Story),
  );
};

export default {
  title: 'Molecules/BottomActionBar',
  component: BottomActionBar,
  decorators: [withRoute],
  parameters: { route: DEFAULT_ROUTE },
  args: { align: 'end' },
  argTypes: {
    align: { control: 'select', options: ['end', 'between', 'start'] },
  },
  render: (args) => (
    <BottomActionBar {...args}>
      <Button variant="outlined" size="compact">Save to draft</Button>
      <Button variant="contained" size="compact">Create Purchase Order</Button>
    </BottomActionBar>
  ),
};

export const ProjectRoute = {
  parameters: { route: '/founder/project/demo' },
};

export const AlignStart = {
  args: { align: 'start' },
};

export const Disabled = {
  render: (args) => (
    <BottomActionBar {...args}>
      <Button variant="outlined" size="compact" disabled>Save to draft</Button>
      <Button variant="contained" size="compact" disabled>Create Purchase Order</Button>
    </BottomActionBar>
  ),
};

// Outside a project route the bar renders nothing.
export const HiddenOutsideProject = {
  parameters: { route: '/founder/home' },
};

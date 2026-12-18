import Tooltip from './Tooltip';

export default {
  title: 'Atoms/Tooltip',
  component: Tooltip,
  args: { title: 'Aggregate 20mm crushed stone, washed', children: 'Aggregate 20mm crushed stone, washed' },
};

export const Truncated = {
  args: { truncate: true },
  render: (args) => <div style={{ width: '10rem', marginTop: '3rem' }}><Tooltip {...args} /></div>,
};

export const Default = {
  args: { title: 'Under development', children: <button type="button">Hover or focus me</button> },
  render: (args) => <div style={{ marginTop: '3rem' }}><Tooltip {...args} /></div>,
};

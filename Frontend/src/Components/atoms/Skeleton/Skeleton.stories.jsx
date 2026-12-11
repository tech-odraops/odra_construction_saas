import Skeleton from './Skeleton';

export default {
  title: 'Atoms/Skeleton',
  component: Skeleton,
  argTypes: { variant: { control: 'select', options: ['text', 'rect', 'rounded', 'circle'] } },
  args: { variant: 'text', width: '60%' },
};

export const Text = {};

export const Rounded = { args: { variant: 'rounded', width: '6rem', height: '1.5rem' } };

export const Circle = { args: { variant: 'circle', width: '2.5rem', height: '2.5rem' } };

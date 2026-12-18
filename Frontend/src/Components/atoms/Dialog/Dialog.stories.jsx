import { useState } from 'react';
import Button from '../Button/Button';
import Dialog from './Dialog';

export default {
  title: 'Atoms/Dialog',
  component: Dialog,
  argTypes: { size: { control: 'select', options: ['xs', 'sm', 'md'] } },
  args: { title: 'Add vendor', size: 'sm' },
};

const Template = (args) => {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="contained" onClick={() => setOpen(true)}>Open dialog</Button>
    <Dialog
      {...args}
      open={open}
      onClose={() => setOpen(false)}
      actions={<>
        <Button variant="outlined" onClick={() => setOpen(false)}>Cancel</Button>
        <Button variant="contained" onClick={() => setOpen(false)}>Save</Button>
      </>}
    >
      Dialog content goes here.
    </Dialog>
  </>;
};

export const Default = { render: Template };

export const Medium = { render: Template, args: { size: 'md' } };

export const WithCloseButton = { render: Template, args: { size: 'xs', subtitle: 'Choose where the material should come from.', closeLabel: 'Close dialog' } };

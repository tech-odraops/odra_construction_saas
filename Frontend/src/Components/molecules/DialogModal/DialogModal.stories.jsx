import { useState } from 'react';
import Button from '../../atoms/Button/Button';
import RadioButton from '../../atoms/RadioButton/RadioButton';
import { Icon } from '../../atoms/Icon/Icon';
import DialogModal from './DialogModal';
import './DialogModal.stories.css';

// Storybook-only sample content.
const UNITS = [
  ['nos', 'Numbers'], ['each', 'Each'], ['pcs', 'Pieces'], ['pair', 'Pair'], ['set', 'Set'],
  ['doz', 'Dozen'], ['box', 'Box'], ['bags', 'Bags'], ['ct', 'Cartridge'], ['pk', 'Pack'],
  ['lot', 'Lot'], ['ls', 'Lumpsum'], ['mm', 'Millimeter'], ['cm', 'Centimeter'], ['m', 'Meter'],
];

const CATEGORIES = [
  'General', 'Carpentry', 'Ceiling', 'Civil', 'Electrical', 'Foundation', 'HVAC', 'Plumbing', 'Painting', 'Flooring',
];

// Each story starts open; the trigger reopens it after it is closed.
function DialogDemo({ triggerLabel = 'Open dialog', render }) {
  const [open, setOpen] = useState(true);
  const close = () => setOpen(false);
  return (
    <>
      <Button variant="contained" size="compact" onClick={() => setOpen(true)}>{triggerLabel}</Button>
      {render({ open, close })}
    </>
  );
}

const matches = (text, query) => text.toLowerCase().includes(query.trim().toLowerCase());

export default {
  title: 'Molecules/DialogModal',
  component: DialogModal,
  parameters: { layout: 'centered' },
  argTypes: {
    width: { control: 'text' },
    showCloseButton: { control: 'boolean' },
    closeOnBackdropClick: { control: 'boolean' },
  },
};

export const Basic = {
  args: { title: 'Indent Actions', subtitle: 'MT005', width: 360 },
  render: (args) => (
    <DialogDemo render={({ open, close }) => (
      <DialogModal {...args} open={open} onClose={close}>
        <div className="dialog-modal-story__actions">
          {['Mark as Closed', 'Share', 'Edit and Create Revision', 'Delete'].map((label) => (
            <button key={label} type="button" className="dialog-modal-story__row" onClick={close}>{label}</button>
          ))}
        </div>
      </DialogModal>
    )} />
  ),
};

function FulfillFromStock(args) {
  const [source, setSource] = useState('');
  return (
    <DialogDemo render={({ open, close }) => (
      <DialogModal
        {...args}
        open={open}
        onClose={close}
        footer={(
          <>
            <Button variant="outlined" size="compact" onClick={close}>Cancel</Button>
            <Button variant="contained" size="compact" onClick={close} disabled={!source}>Continue</Button>
          </>
        )}
      >
        <div className="dialog-modal-story__options" role="radiogroup" aria-label="Fulfilment source">
          <div className="dialog-modal-story__option">
            <span className="dialog-modal-story__option-copy">
              <strong>Request from another Site</strong>
              <span>Ask another site to deliver from their available stock</span>
            </span>
            <RadioButton size="md" name="fulfil-source" value="site" checked={source === 'site'} onChange={() => setSource('site')} aria-label="Request from another Site" />
          </div>
          <div className="dialog-modal-story__option">
            <span className="dialog-modal-story__option-copy">
              <strong>Request to Warehouse</strong>
              <span>Ask the warehouse to deliver from available stock</span>
            </span>
            <RadioButton size="md" name="fulfil-source" value="warehouse" checked={source === 'warehouse'} onChange={() => setSource('warehouse')} aria-label="Request to Warehouse" />
          </div>
        </div>
      </DialogModal>
    )} />
  );
}

export const SubtitleAndFooter = {
  name: 'Subtitle + footer (Fulfill From Stock)',
  args: {
    title: 'Fulfill From Stock',
    subtitle: 'Choose where the requested material should be fulfilled from.',
    width: 528,
  },
  render: (args) => <FulfillFromStock {...args} />,
};

function SelectUnit(args) {
  const [query, setQuery] = useState('');
  const units = UNITS.filter(([abbr, name]) => matches(abbr, query) || matches(name, query));
  return (
    <DialogDemo render={({ open, close }) => (
      <DialogModal
        {...args}
        open={open}
        onClose={close}
        search={{ variant: 'compact', value: query, onChange: setQuery, placeholder: 'Search unit...' }}
        headerActions={(
          <Button iconOnly border={false} hover={false} className="dialog-modal__header-button" aria-label="Add unit">
            <Icon variant="plus-math" size="md" gradient="primary" />
          </Button>
        )}
      >
        <ul className="dialog-modal-story__list">
          {units.map(([abbr, name]) => (
            <li key={abbr}>
              <button type="button" className="dialog-modal-story__row dialog-modal-story__row--split" onClick={close}>
                <span>{abbr}</span>
                <span className="dialog-modal-story__muted">{name}</span>
              </button>
            </li>
          ))}
        </ul>
        {units.length === 0 && <p className="dialog-modal-story__empty">No units match your search.</p>}
      </DialogModal>
    )} />
  );
}

export const CompactSearch = {
  name: 'Compact search (Select unit)',
  args: { title: 'Select unit of work update', width: 520 },
  render: (args) => <SelectUnit {...args} />,
};

function SelectWorkCategory(args) {
  const [query, setQuery] = useState('');
  const categories = CATEGORIES.filter((name) => matches(name, query));
  return (
    <DialogDemo render={({ open, close }) => (
      <DialogModal
        {...args}
        open={open}
        onClose={close}
        search={{ variant: 'open', value: query, onChange: setQuery, placeholder: 'Search category...' }}
      >
        <ul className="dialog-modal-story__list">
          {categories.map((name) => (
            <li key={name}>
              <button type="button" className="dialog-modal-story__row" onClick={close}>
                <span className="dialog-modal-story__avatar" aria-hidden="true">{name.charAt(0)}</span>
                {name}
              </button>
            </li>
          ))}
        </ul>
        {categories.length === 0 && <p className="dialog-modal-story__empty">No categories match your search.</p>}
      </DialogModal>
    )} />
  );
}

export const OpenSearch = {
  name: 'Open search (Work Category)',
  args: { title: 'Select Work Category', width: 590 },
  render: (args) => <SelectWorkCategory {...args} />,
};

export const CustomWidth = {
  args: {
    title: 'Labour x',
    width: '22rem',
    closeOnBackdropClick: false,
  },
  render: (args) => (
    <DialogDemo render={({ open, close }) => (
      <DialogModal
        {...args}
        open={open}
        onClose={close}
        footer={(
          <>
            <Button variant="outlined" size="compact" onClick={close}>Cancel</Button>
            <Button variant="contained" size="compact" onClick={close}>Confirm</Button>
          </>
        )}
      >
        <div className="dialog-modal-story__cards">
          {['Update labour and wages', 'Excess Supply', 'Mark ‘Labour’ as inactive', 'Archive Labour'].map((label) => (
            <button key={label} type="button" className="dialog-modal-story__card">{label}</button>
          ))}
        </div>
      </DialogModal>
    )} />
  ),
};

export const NoFooter = {
  name: 'No footer (Add Attachment)',
  args: { title: 'Add Attachment', width: 410 },
  render: (args) => (
    <DialogDemo render={({ open, close }) => (
      <DialogModal {...args} open={open} onClose={close}>
        <ul className="dialog-modal-story__list">
          {['Camera', 'ODRAOPS Gallery', 'Phone Gallery'].map((label) => (
            <li key={label}>
              <button type="button" className="dialog-modal-story__row" onClick={close}>{label}</button>
            </li>
          ))}
        </ul>
      </DialogModal>
    )} />
  ),
};

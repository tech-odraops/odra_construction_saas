import FormStepHeader from './FormStepHeader';

export default {
  title: 'Molecules/FormStepHeader',
  component: FormStepHeader,
  args: {
    eyebrow: 'Create purchase order / Step 1 of 2',
    title: 'Add Quantity & financial details',
    backLabel: 'Back to indent',
    backDisabled: false,
  },
  argTypes: { onBack: { action: 'back' } },
};

export const Default = {};

export const WithoutBack = { args: { onBack: undefined } };

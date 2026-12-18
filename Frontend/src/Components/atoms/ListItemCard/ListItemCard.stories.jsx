import ListItemCard, { ListItemCardList } from './ListItemCard';

export const indentItems = [
  {
    id: 'MT004',
    title: 'MT004',
    sectionName: 'Shiva Residency',
    sectionDate: '12 Nov 2026',
    status: 'Open',
    createdBy: 'Anita Site Engineer',
    createdDate: '12 Nov',
    expectedDelivery: '18 Nov',
    material: 'Cement',
  },
  {
    id: 'MT005',
    title: 'MT005',
    sectionName: 'Green Valley',
    sectionDate: '13 Nov 2026',
    status: 'Closed',
    createdBy: 'Rakesh Engineer',
    createdDate: '13 Nov',
    expectedDelivery: '20 Nov',
    material: 'Steel',
  },
];

export const indentSections = indentItems.map((item) => ({
  name: item.sectionName,
  date: item.sectionDate,
  items: [item],
}));

export default {
  title: 'Atoms/ListItemCard',
  component: ListItemCard,
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    iconVariant: {
      control: 'text',
    },
  },
};

export const Indent = {
  args: {
    title: indentItems[0].title,
    iconVariant: 'universal-material',
    statuses: [{
      label: indentItems[0].status,
      status: indentItems[0].status.toLowerCase(),
    }],
    details: [
      {
        label: 'Created By',
        value: indentItems[0].createdBy,
        sub: indentItems[0].createdDate,
      },
      { label: 'Expected Delivery', value: indentItems[0].expectedDelivery },
      { label: 'Material', value: indentItems[0].material },
    ],
    moreLabel: `More actions for ${indentItems[0].title}`,
  },
};

export const Gallery = {
  render: () => (
    <div style={{ width: 'min(67.5rem, calc(100vw - 2rem))' }}>
      <ListItemCardList sections={indentSections} />
    </div>
  ),
  parameters: { controls: { disable: true } },
};

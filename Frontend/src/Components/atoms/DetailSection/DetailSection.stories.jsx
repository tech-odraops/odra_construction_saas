import { Icon } from '../Icon/Icon';
import DetailSection from './DetailSection';

export default {
  title: 'Atoms/DetailSection',
  component: DetailSection,
  args: { title: 'Linked indent', children: 'Section content' },
};

export const Default = {};

export const Collapsible = {
  args: { title: 'Delivery & Billing Details', icon: <Icon variant="open-parcel" gradient="primary" />, collapsible: true },
};

export const WithMeta = {
  args: { title: 'Requested Items', meta: '3 Items' },
};

export const Flush = {
  args: { title: 'Ordered Materials', collapsible: true, flush: true },
};

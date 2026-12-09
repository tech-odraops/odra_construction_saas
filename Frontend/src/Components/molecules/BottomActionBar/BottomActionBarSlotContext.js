import { createContext } from "react";

// undefined: no layout slot (e.g. Storybook), the bar renders inline as a sticky footer.
// null: the layout slot exists but is not mounted yet.
// HTMLElement: the layout slot the bar is portalled into.
const BottomActionBarSlotContext = createContext(undefined);

export default BottomActionBarSlotContext;

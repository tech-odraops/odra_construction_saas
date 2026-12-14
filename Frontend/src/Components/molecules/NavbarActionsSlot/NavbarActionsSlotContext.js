import { createContext } from "react";

// The DOM node in the app navbar where a page can portal its own actions (for example project chat).
const NavbarActionsSlotContext = createContext(null);

export default NavbarActionsSlotContext;

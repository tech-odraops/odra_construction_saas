const ROLE_HOMES = {
  Founder: "/founder/home",
  "Site Engineer": "/site-engineer/home",
};

// Dashboard a role lands on after signing in; undefined when the role has none.
export const getRoleHome = (role) => ROLE_HOMES[role];

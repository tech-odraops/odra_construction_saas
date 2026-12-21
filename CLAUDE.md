# Odra Ops – Claude instructions

Multi-tenant construction SaaS. Frontend: React + Vite (JavaScript, no TypeScript, no Tailwind), Redux Toolkit + Redux Persist, MUI + Bootstrap. Backend: Node/Express (CommonJS), MongoDB/Mongoose, JWT in HTTP-only cookies, Socket.IO.

## General rules
- Inspect the existing code first. Make the smallest complete change. No unrelated refactors.
- Preserve business logic. Never claim a feature exists without checking the code.
- Git: feature branches -> PR into `dev`. Never push to `main`.
- Do not commit, push, or deploy unless asked.

## Security (backend)
- Enforce tenant isolation in the backend. Never trust organization or project IDs sent from the frontend.
- Auth uses HTTP-only cookies. Never reintroduce tokens in localStorage.
- Never expose secrets or render untrusted HTML.

## Frontend rules
Read `.github/agents/atoms.md` before creating or changing any screen or component.
- Use existing atoms in `Frontend/src/Components/atoms/` before MUI. Use MUI only when no atom fits. Don't create duplicate atoms.
- Avoid overriding atoms through CSS classes unless really necessary.
- Keep JSX and CSS in separate files.
- No hard-coded px, colors, radii, font sizes, or durations. Use variables from `variables.css`. For a new token, add it to `Frontend/src/shared-theme/themePrimitives.js` and run `npm run variables` in `Frontend/`.
- Never edit `variables.css` or generated icon files by hand.
- Notifications: use `showPopup` from `usePopup`. Never use react-toastify.
- Shimmer/skeleton only for backend data, never for icons, images, or static labels.
- Handle loading, error, empty, and disabled states. Prevent double submits. Never show success after a failure.
- Accessibility: labels, keyboard support, focus handling. Respect `prefers-reduced-motion`.
- If an atom changes, update `.github/agents/atoms.md`.

## API work
- Follow the existing API client, interceptors, and Swagger (`Backend/swagger.yaml`). Never invent endpoints or fields, and no fake data.

## Validation
From `Frontend/`: `npm run lint` (plus `npm run variables` or `npm run icons` when relevant, and `npm run build` for bigger changes). Report real results only.

## When reviewing a PR
Check against every rule above and report:
1. Bugs and security or tenant-isolation issues (highest priority)
2. Atom, CSS-variable, and Popup rule violations
3. Missing loading or error handling
Point to file and line, and suggest the fix. Be concise and skip praise.

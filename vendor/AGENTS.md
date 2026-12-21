# Project rules
- This is the aasPass vendor (store owner) app. It lives in the aasPass monorepo next to the customer app (`../mobile`) and the NestJS backend (`../server`). Keep the apps independent: never import code across app folders.
- This project uses Expo Router and React Native. Screens live in app/; portable vendor domain code lives in src/features/vendor.
- Types in model.ts mirror backend DTOs exactly; never invent fields or endpoints. Why: live mode must match the real API.
- Every adapter in api/vendor.ts branches on session mode: live calls the backend, sample-store mode uses in-memory demo data. Why: demo works without a server.
- Live vendor orders use the backend's authenticated store-order endpoints and real-time order events; local sample-store sessions continue to use in-memory demo data. Keep API types aligned with the backend DTOs.
- Data hooks use TanStack Query from native screens; session mode is only known after secure session hydration.
- Use npm for dependency commands in this workspace. Bun is not installed, and Expo SDK-compatible native versions should be chosen with `npx expo install`.
